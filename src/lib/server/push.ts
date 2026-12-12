import webpush from 'web-push';
import type { Lang } from '@/config/alami.config';
import { db } from './supabase';

/**
 * Web Push sender.
 * - never throws: a notification problem must not break the action that triggered it
 * - anti-duplicate: every event has a key; it is sent at most once (notification_log)
 * - per-device language (darja / ar) and automatic cleanup of dead subscriptions
 */

type Text = Record<Lang, string>;
export interface PushMessage {
  title: Text;
  body: Text;
  /** page opened when the notification is tapped */
  url: string;
  /** same tag replaces the previous notification on the device instead of stacking */
  tag?: string;
  /** money movement → open staff tabs play the cash / discount sound */
  kind?: 'credit' | 'debit';
}
export type PushTarget = { ticketId: string } | { barberId: string } | { owner: true };

let configured: boolean | null = null;
function ready(): boolean {
  if (configured !== null) return configured;
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (configured = false);
  try {
    webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@alami.local', pub, priv);
    configured = true;
  } catch (e) {
    console.error('[push] bad VAPID config', e);
    configured = false;
  }
  return configured;
}

export function pushConfigured() {
  return ready();
}

/** Claim the event key; false if it was already sent (duplicate). */
async function claim(eventKey: string): Promise<boolean> {
  const { data, error } = await db()
    .from('notification_log')
    .upsert({ event_key: eventKey }, { onConflict: 'event_key', ignoreDuplicates: true })
    .select('event_key');
  if (error) return false; // table missing (migration 003 not run) → skip silently
  // occasional cleanup of old keys
  if (Math.random() < 0.02) {
    await db().from('notification_log').delete().lt('created_at', new Date(Date.now() - 14 * 86_400_000).toISOString());
  }
  return (data?.length ?? 0) > 0;
}

interface SubRow {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  lang: Lang;
  failed_count: number;
}

export async function notify(target: PushTarget, msg: PushMessage, eventKey: string): Promise<void> {
  try {
    if (!ready()) return;
    let q = db().from('push_subscriptions').select('id,endpoint,p256dh,auth,lang,failed_count');
    if ('ticketId' in target) q = q.eq('role', 'customer').eq('ticket_id', target.ticketId);
    else if ('barberId' in target) q = q.eq('role', 'barber').eq('barber_id', target.barberId);
    else q = q.eq('role', 'owner');
    const { data, error } = await q;
    if (error || !data?.length) return;
    if (!(await claim(eventKey))) return; // duplicate event

    let delivered = 0;
    await Promise.allSettled(
      (data as SubRow[]).map(async (s) => {
        const lang: Lang = s.lang === 'ar' ? 'ar' : 'darja';
        const payload = JSON.stringify({ title: msg.title[lang], body: msg.body[lang], url: msg.url, tag: msg.tag ?? eventKey, key: eventKey, kind: msg.kind });
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 60 * 60, urgency: 'high' });
          delivered++;
          if (s.failed_count) await db().from('push_subscriptions').update({ failed_count: 0 }).eq('id', s.id);
        } catch (e) {
          const status = (e as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410 || s.failed_count >= 5) {
            await db().from('push_subscriptions').delete().eq('id', s.id); // expired / unsubscribed device
          } else {
            await db().from('push_subscriptions').update({ failed_count: s.failed_count + 1 }).eq('id', s.id);
          }
        }
      }),
    );
    // Nothing reached any device → release the key so the same event can be retried.
    if (!delivered) await db().from('notification_log').delete().eq('event_key', eventKey);
  } catch (e) {
    console.error('[push] notify failed', e);
  }
}

/** Diagnostics: send a test alert straight to one browser endpoint, report each push-service answer. */
export async function sendTest(endpoint: string, lang: Lang) {
  if (!ready()) return { configured: false, results: [] as { role: string; ok: boolean; status?: number; error?: string }[] };
  const { data } = await db().from('push_subscriptions').select('id,role,endpoint,p256dh,auth').eq('endpoint', endpoint);
  const rows = (data ?? []) as (SubRow & { role: string })[];
  const results = await Promise.all(
    rows.slice(0, 1).map(async (s) => {
      const payload = JSON.stringify({
        title: lang === 'ar' ? 'إشعار تجريبي ✓' : 'إشعار تجريبي ✓',
        body: lang === 'ar' ? 'الإشعارات تعمل على هذا الجهاز.' : 'الإشعارات خدامين فهاد الجهاز.',
        url: '/',
        tag: 'alami-test',
        key: `test:${Date.now()}`,
      });
      try {
        const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 120, urgency: 'high' });
        return { role: s.role, ok: true, status: r.statusCode };
      } catch (e) {
        const err = e as { statusCode?: number; body?: string; message?: string };
        if (err.statusCode === 404 || err.statusCode === 410) await db().from('push_subscriptions').delete().eq('endpoint', endpoint);
        return { role: s.role, ok: false, status: err.statusCode, error: (err.body || err.message || 'error').slice(0, 200) };
      }
    }),
  );
  return { configured: true, roles: rows.map((r) => r.role), results };
}

// ---------------------------------------------------------------------------
// Message helpers (Darja + MSA)
// ---------------------------------------------------------------------------
const DH = (n: number) => `${Math.abs(Math.round(n * 100) / 100)} DH`;

export const messages = {
  called: (n: number, barber: string): PushMessage => ({
    title: { darja: `جا دورك! نوبة ${n}`, ar: `حان دورك! رقم ${n}` },
    body: { darja: `سير للكرسي عند ${barber} دابا.`, ar: `توجه الآن إلى كرسي ${barber}.` },
    url: '',
    tag: 'queue',
  }),
  next: (n: number, barber: string): PushMessage => ({
    title: { darja: `قرب دورك (نوبة ${n})`, ar: `اقترب دورك (رقم ${n})` },
    body: { darja: `نتا اللي من بعد عند ${barber}. قرب للصالون.`, ar: `أنت التالي لدى ${barber}. اقترب من الصالون.` },
    url: '',
    tag: 'queue',
  }),
  noShow: (n: number): PushMessage => ({
    title: { darja: `فاتتك النوبة ${n}`, ar: `فاتك الدور رقم ${n}` },
    body: { darja: 'ما جيتيش فالوقت ديال المهلة. تقدر تشد نوبة جديدة.', ar: 'لم تحضر خلال المهلة. يمكنك حجز دور جديد.' },
    url: '',
    tag: 'queue',
  }),
  removedByBarber: (n: number): PushMessage => ({
    title: { darja: `النوبة ${n} تلغات`, ar: `أُلغي الدور رقم ${n}` },
    body: { darja: 'الحلاق حيد النوبة ديالك من الطابور.', ar: 'قام الحلاق بإزالة دورك من القائمة.' },
    url: '',
    tag: 'queue',
  }),
  newClient: (name: string, n: number, booking: boolean): PushMessage => ({
    title: { darja: booking ? `حجز جديد لغدا: ${name}` : `كليان جديد: ${name}`, ar: booking ? `حجز جديد للغد: ${name}` : `زبون جديد: ${name}` },
    body: { darja: `نوبة رقم ${n}`, ar: `رقم الدور ${n}` },
    url: '/barber#queue',
    tag: 'barber-queue',
  }),
  clientLeft: (name: string, n: number): PushMessage => ({
    title: { darja: `${name} سحب النوبة`, ar: `${name} انسحب من الدور` },
    body: { darja: `النوبة ${n} ولات خاوية.`, ar: `الدور رقم ${n} أصبح شاغرًا.` },
    url: '/barber#queue',
    tag: 'barber-queue',
  }),
  wallet: (type: string, amount: number, balance: number, reason: string | null): PushMessage => {
    const label: Record<string, Text> = {
      deduction: { darja: 'ناقص', ar: 'خصم' },
      full_payout: { darja: 'تخلصتي كامل', ar: 'تسوية كاملة' },
      partial_payout: { darja: 'تخلصتي', ar: 'دفعة' },
      rollover_save: { darja: 'تدخر ليك', ar: 'ادخار' },
      rollover_release: { darja: 'خرج من المدخر', ar: 'سحب من المدخرات' },
      bonus: { darja: 'زيادة', ar: 'مكافأة' },
      reimbursement: { darja: 'ترجع ليك مصروف', ar: 'تعويض مصروف' },
      price_edit: { darja: 'تبدل مبلغ خدمة', ar: 'تعديل مبلغ خدمة' },
      credit_hold: { darja: 'نوار: مازال ما تخلص', ar: 'دين: لم يُسدَّد بعد' },
      credit_paid: { darja: 'نوار تخلص', ar: 'تم تسديد الدين' },
      handover_return: { darja: 'رجع ليك الرصيد', ar: 'أُعيد إليك الرصيد' },
    };
    const l = label[type] ?? { darja: 'تبديل فالرصيد', ar: 'تعديل في الرصيد' };
    const sign = amount < 0 ? '-' : '+';
    return {
      title: { darja: `الرصيد: ${l.darja} ${sign}${DH(amount)}`, ar: `الرصيد: ${l.ar} ${sign}${DH(amount)}` },
      body: {
        darja: `${reason ? `السبب: ${reason} · ` : ''}الصولد دابا: ${balance < 0 ? '-' : ''}${DH(balance)}`,
        ar: `${reason ? `السبب: ${reason} · ` : ''}الرصيد الحالي: ${balance < 0 ? '-' : ''}${DH(balance)}`,
      },
      url: '/bank',
      tag: 'wallet',
      kind: type === 'rollover_save' ? undefined : type === 'deduction' || amount < 0 && type !== 'full_payout' && type !== 'partial_payout' ? 'debit' : 'credit',
    };
  },
  /** money added by a service */
  bankIn: (amount: number, balance: number, reason: string): PushMessage => ({
    title: { darja: `البنك: دخلو ليك +${DH(amount)}`, ar: `البنك: أُضيف إليك +${DH(amount)}` },
    body: {
      darja: `${reason} · الرصيد: ${balance < 0 ? '-' : ''}${DH(balance)}`,
      ar: `${reason} · الرصيد: ${balance < 0 ? '-' : ''}${DH(balance)}`,
    },
    url: '/bank',
    tag: 'wallet',
    kind: 'credit',
  }),
  transferIn: (from: string, amount: number, reason: string): PushMessage => ({
    title: { darja: `البنك: ${from} صيفط ليك ${DH(amount)}`, ar: `البنك: حوّل إليك ${from} مبلغ ${DH(amount)}` },
    body: { darja: `السبب: ${reason}`, ar: `السبب: ${reason}` },
    url: '/bank',
    tag: 'wallet',
    kind: 'credit',
  }),
  handover: (from: string, amount: number): PushMessage => ({
    title: { darja: `تسليم رصيد: ${from} · ${DH(amount)}`, ar: `تسليم رصيد: ${from} · ${DH(amount)}` },
    body: { darja: 'خاصك تسلمو ليه. ما تحسبش فالفلوس ديالك.', ar: 'مبلغ مستحق التسليم له، غير محسوب في أموالك.' },
    url: '/admin#barbers',
    tag: 'owner-logs',
  }),
  handoverPaid: (amount: number): PushMessage => ({
    title: { darja: `البنك: تسلم ليك ${DH(amount)}`, ar: `البنك: تم تسليمك ${DH(amount)}` },
    body: { darja: 'مول الصالون أكد التسليم ديال الرصيد.', ar: 'أكد صاحب الصالون تسليم الرصيد.' },
    url: '/bank',
    tag: 'wallet',
  }),
  attendance: (kind: 'late' | 'early', amount: number): PushMessage =>
    kind === 'late'
      ? {
          title: { darja: `تعطلتي شوية: -${DH(amount)}`, ar: `تأخرت قليلًا: -${DH(amount)}` },
          body: { darja: 'ما تخافش، غادي يرجعو ليك اليوم.', ar: 'لا تقلق، سيُعاد إليك المبلغ اليوم.' },
          url: '/bank',
          tag: 'attendance',
          kind: 'debit',
        }
      : {
          title: { darja: `جيتي بكري: +${DH(amount)}`, ar: `حضرت مبكرًا: +${DH(amount)}` },
          body: { darja: 'تبارك الله عليك! هادو ديالك.', ar: 'أحسنت! هذه المكافأة لك.' },
          url: '/bank',
          tag: 'attendance',
          kind: 'credit',
        },
  approaching: (n: number, minutes: number, barber: string): PushMessage => ({
    title: { darja: `قرب دورك (نوبة ${n})`, ar: `اقترب دورك (رقم ${n})` },
    body: { darja: `تقريبا ${minutes} دقيقة عند ${barber}. وجد راسك.`, ar: `حوالي ${minutes} دقيقة لدى ${barber}. استعد.` },
    url: '',
    tag: 'queue',
  }),
  reminder: (n: number, barber: string): PushMessage => ({
    title: { darja: `${barber} كيفكرك: نوبة ${n}`, ar: `${barber} يذكّرك: رقم ${n}` },
    body: { darja: 'قرب للصالون، دورك قريب.', ar: 'اقترب من الصالون، دورك قريب.' },
    url: '',
    tag: 'queue',
  }),
  forgotFinish: (name: string, n: number): PushMessage => ({
    title: { darja: `واش ساليتي مع ${name}؟`, ar: `هل انتهيت من ${name}؟` },
    body: { darja: `النوبة ${n}: ورك على "سالا" باش يتحرك الطابور.`, ar: `الدور ${n}: اضغط "إنهاء" ليتقدم الطابور.` },
    url: '/barber#queue',
    tag: 'barber-flow',
  }),
  forgotStart: (name: string, n: number): PushMessage => ({
    title: { darja: `واش بديتي مع ${name}؟`, ar: `هل بدأت مع ${name}؟` },
    body: { darja: `النوبة ${n}: ورك على "بدا" ولا عيط عليه.`, ar: `الدور ${n}: اضغط "ابدأ" أو استدعه.` },
    url: '/barber#queue',
    tag: 'barber-flow',
  }),
  graceEnding: (name: string, n: number): PushMessage => ({
    title: { darja: `المهلة ديال ${name} قربات تسالي`, ar: `مهلة ${name} على وشك الانتهاء` },
    body: { darja: `النوبة ${n}: إلا جا ورك على "بدا".`, ar: `الدور ${n}: إن حضر فاضغط "ابدأ".` },
    url: '/barber#queue',
    tag: 'barber-flow',
  }),
  autoCompleted: (name: string, price: number, barber: string): PushMessage => ({
    title: { darja: `تسالات بوحدها: ${name} · ${DH(price)}`, ar: `إنهاء تلقائي: ${name} · ${DH(price)}` },
    body: { darja: `${barber} · إلا كان الثمن غالط بدلو.`, ar: `${barber} · عدّل السعر إن كان غير صحيح.` },
    url: '/barber#queue',
    tag: 'barber-flow',
  }),
  autoClosed: (name: string, n: number): PushMessage => ({
    title: { darja: `${name} تحيد من الطابور`, ar: `أُزيل ${name} من الطابور` },
    body: { darja: `النوبة ${n} فات وقتها بلا "بدا". تقدر ترجعو.`, ar: `انقضى وقت الدور ${n} دون بدء. يمكنك إعادته.` },
    url: '/barber#queue',
    tag: 'barber-flow',
  }),
  autoClosedClient: (n: number): PushMessage => ({
    title: { darja: `النوبة ${n} سالا وقتها`, ar: `انتهى وقت الدور رقم ${n}` },
    body: { darja: 'إلا مازال ما حسنتيش هضر مع الحلاق.', ar: 'إن لم تُخدم بعد فتحدث مع الحلاق.' },
    url: '',
    tag: 'queue',
  }),
  ownerDiscount: (barber: string, expected: number, final: number, reason: string | null): PushMessage => ({
    title: { darja: `نقص فالثمن عند ${barber}`, ar: `تخفيض في السعر لدى ${barber}` },
    body: { darja: `${DH(expected)} → ${DH(final)}${reason ? ` · ${reason}` : ''}`, ar: `${DH(expected)} ← ${DH(final)}${reason ? ` · ${reason}` : ''}` },
    url: '/admin#logs',
    tag: 'owner-logs',
  }),
  newRequest: (name: string, barber: string, forTomorrow: boolean): PushMessage => ({
    title: { darja: `طلب جديد: ${name}`, ar: `طلب جديد: ${name}` },
    body: {
      darja: `${barber} · ${forTomorrow ? 'لغدا' : 'قبل الحلان'} – خاصو الموافقة ديالك`,
      ar: `${barber} · ${forTomorrow ? 'للغد' : 'قبل الافتتاح'} – يحتاج موافقتك`,
    },
    url: '/barber#queue',
    tag: 'requests',
  }),
  requestApproved: (n: number, isToday: boolean): PushMessage => ({
    title: { darja: `تقبل الطلب ديالك! نوبة ${n}`, ar: `تمت الموافقة على طلبك! رقم ${n}` },
    body: { darja: isToday ? 'دخلتي للطابور ديال اليوم.' : 'النوبة ديالك محجوزة لغدا.', ar: isToday ? 'دخلت قائمة انتظار اليوم.' : 'دورك محجوز للغد.' },
    url: '',
    tag: 'queue',
  }),
  requestRejected: (): PushMessage => ({
    title: { darja: 'الطلب ما تقبلش', ar: 'لم تتم الموافقة على الطلب' },
    body: { darja: 'تقدر تشد نوبة فوقت آخر.', ar: 'يمكنك حجز دور في وقت آخر.' },
    url: '',
    tag: 'queue',
  }),
  gameWinner: (name: string, n: number, prize: string): PushMessage => ({
    title: { darja: `ربح: ${name} (نوبة ${n})`, ar: `فائز: ${name} (رقم ${n})` },
    body: { darja: `الجائزة: ${prize}`, ar: `الجائزة: ${prize}` },
    url: '/barber#queue',
    tag: 'barber-queue',
  }),
  creditPaid: (barber: string, share: number): PushMessage => ({
    title: { darja: `نوار تخلص · ${barber}`, ar: `تم تسديد دين · ${barber}` },
    body: { darja: `تزاد للحلاق ${DH(share)}`, ar: `أضيف للحلاق ${DH(share)}` },
    url: '/admin#expenses',
    tag: 'owner-logs',
  }),
  complaint: (barber: string, client: string, rating: number): PushMessage => ({
    title: { darja: `شكاية على ${barber}`, ar: `شكوى بخصوص ${barber}` },
    body: { darja: `${client} · ${rating <= 2 ? 'ماشي راضي' : 'متوسط'}`, ar: `${client} · ${rating <= 2 ? 'غير راضٍ' : 'متوسط'}` },
    url: '/admin#feedback',
    tag: 'owner-logs',
  }),
  paidMismatch: (name: string, recorded: number, claimed: number): PushMessage => ({
    title: { darja: `فرق فالخلاص: ${name}`, ar: `اختلاف في الدفع: ${name}` },
    body: { darja: `مسجل ${DH(recorded)} · الكليان قال ${DH(claimed)}`, ar: `المسجل ${DH(recorded)} · الزبون صرّح بـ ${DH(claimed)}` },
    url: '/admin#catalog',
    tag: 'owner-logs',
  }),
  ownerExpense: (barber: string, desc: string, amount: number, pocket: boolean): PushMessage => ({
    title: { darja: `مصروف جديد: ${DH(amount)}`, ar: `مصروف جديد: ${DH(amount)}` },
    body: {
      darja: `${barber} · ${desc}${pocket ? ' · من جيبو (خاص يترجع ليه)' : ''}`,
      ar: `${barber} · ${desc}${pocket ? ' · من جيبه (يحتاج تعويضًا)' : ''}`,
    },
    url: '/admin#expenses',
    tag: 'owner-expenses',
  }),
};

export const ticketUrl = (code: string) => `/ticket/${code}`;
