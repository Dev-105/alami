'use client';
import { useEffect, useMemo, useState } from 'react';
import { apiPost } from '@/lib/api';
import { usePrefs } from '@/components/Providers';
import { Button, Card, Fold } from '@/components/ui';
import { Ico } from '@/components/Icon';
import { readArchive, saveToArchive, type FeedbackArchive } from '@/lib/feedbackArchive';
import { ComplaintsPanel } from './Complaints';
import { ReviewsPanel } from './Reviews';
import type { Act, AdminData } from './shared';

/**
 * "Seen" marker for reviews & complaints: the last time the owner opened the section.
 * Kept on the server (app_settings.feedback_seen_at → same on every owner device) and on
 * this device (so leaving and coming back works even before the data is reloaded).
 */
const LOCAL_KEY = 'alami-feedback-seen-at';

export function feedbackSeenAt(data: AdminData): number {
  let local = 0;
  try {
    local = Number(localStorage.getItem(LOCAL_KEY)) || 0;
  } catch {}
  return Math.max(Number(data.settings?.feedback_seen_at) || 0, local);
}

const ts = (s: string | null | undefined) => (s ? new Date(s).getTime() : 0);

/** How many reviews + complaints arrived since the owner last opened the section. */
export function unseenFeedback(data: AdminData): number {
  const at = feedbackSeenAt(data);
  return (data.complaints ?? []).filter((c) => ts(c.created_at) > at).length + (data.reviews ?? []).filter((r) => ts(r.finished_at) > at).length;
}

const EMPTY: FeedbackArchive = { complaints: [], reviews: [] };

/**
 * Reviews & complaints section. Entering it marks everything as seen right away (no button,
 * no reply): the items that are new on THIS visit keep their strong color until the owner
 * leaves; next time they look normal and only newer ones stand out.
 */
export function FeedbackSection({ data, act }: { data: AdminData; act: Act }) {
  const { t, ask, toast } = usePrefs();
  const [seenBefore] = useState(() => feedbackSeenAt(data));
  const [saved, setSaved] = useState<FeedbackArchive>(EMPTY);
  useEffect(() => {
    setSaved(readArchive());
    const now = Date.now();
    try {
      localStorage.setItem(LOCAL_KEY, String(now));
    } catch {}
    // silent: no toast, no reload
    apiPost('/api/admin/action', { type: 'set_setting', key: 'feedback_seen_at', value: now }).catch(() => null);
  }, []);

  const complaints = data.complaints ?? [];
  const reviews = data.reviews ?? [];
  const online = complaints.length + reviews.length;
  // only what is no longer online (an item the server kept is not listed twice)
  const local = useMemo(() => {
    const ids = new Set([...(data.complaints ?? []), ...(data.reviews ?? [])].map((x) => x.id));
    return { complaints: saved.complaints.filter((x) => !ids.has(x.id)), reviews: saved.reviews.filter((x) => !ids.has(x.id)) };
  }, [saved, data.complaints, data.reviews]);
  const nLocal = local.complaints.length + local.reviews.length;

  async function clear() {
    if (!(await ask({ title: t('fbClear'), message: t('fbClearAsk', { n: online }), danger: true, confirmLabel: t('fbClear') }))) return false;
    const name = (id: string | null) => data.barbers.find((b) => b.id === id)?.display_name;
    // 1. the copy on this phone first – nothing is deleted online unless it can be read back
    const ok = saveToArchive({
      complaints: complaints.map((c) => ({ ...c, barber_name: name(c.barber_id) })),
      reviews: reviews.map((r) => ({ ...r, barber_name: name(r.barber_id) })),
    });
    if (!ok) {
      toast(t('fbSaveFailed'), 'err');
      return false;
    }
    setSaved(readArchive());
    // 2. then exactly those items online
    return act({ type: 'clear_feedback', complaints: complaints.map((x) => x.id), reviews: reviews.map((x) => x.id) }, t('fbCleared')).catch(() => null);
  }

  return (
    <div className="space-y-3">
      {online === 0 && <Card className="py-8 text-center text-lg font-bold text-zinc-500">{t('fbNone')}</Card>}
      {complaints.length > 0 && <ComplaintsPanel data={data} seenBefore={seenBefore} />}
      <ReviewsPanel data={data} seenBefore={seenBefore} />

      {online > 0 && (
        <Card className="space-y-3">
          <p className="text-base">{t('fbClearHint')}</p>
          <Button variant="soft" size="lg" className="w-full" onClick={clear}>
            <Ico name="trash" /> {t('fbClear')}
          </Button>
        </Card>
      )}

      {nLocal > 0 && (
        <Fold icon="archive" title={t('fbLocal')} note={String(nLocal)}>
          <div className="space-y-3">
            <p className="flex gap-2 rounded-2xl bg-amber-100 p-3 text-base font-semibold text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
              <Ico name="warning" size={20} className="mt-1 shrink-0" /> <span>{t('fbLocalWarn')}</span>
            </p>
            {local.complaints.length > 0 && <ComplaintsPanel data={{ ...data, complaints: local.complaints }} seenBefore={Infinity} />}
            <ReviewsPanel data={{ ...data, reviews: local.reviews }} seenBefore={Infinity} />
          </div>
        </Fold>
      )}
    </div>
  );
}
