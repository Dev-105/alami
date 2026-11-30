'use client';
import { useEffect, useState } from 'react';
import { diagnosePush, usePush, type DiagStep, type PushRole } from '@/lib/push';
import { usePrefs } from './Providers';
import { Ico, Icon3D } from './Icon';
import { Button, Toggle } from './ui';
import type { I18nKey } from '@/config/i18n';

const DISMISS = 'alami-push-prompt-dismissed:';
const promptBody: Record<PushRole['role'], I18nKey> = {
  barber: 'notifPromptBarber',
  owner: 'notifPromptOwner',
  customer: 'notifPromptCustomer',
};

/** First-entry card asking to allow notifications (permission needs a user click). */
export function NotifyPrompt({ target }: { target: PushRole }) {
  const { t, lang, toast } = usePrefs();
  const push = usePush(target, lang);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    setHidden(!!localStorage.getItem(DISMISS + target.role));
  }, [target.role]);

  if (hidden || push.on || push.status === 'denied' || push.status === 'unsupported') return null;

  if (push.status === 'ios-install') {
    return (
      <div className="flex items-start gap-3 rounded-2xl border border-sky-500/40 bg-sky-50 p-3 text-sm dark:bg-sky-500/10">
        <Icon3D name="phone" tone="sky" size="sm" />
        <p className="flex-1 font-semibold">{t('notifIosInstall')}</p>
        <button className="text-zinc-500" onClick={() => (localStorage.setItem(DISMISS + target.role, '1'), setHidden(true))} aria-label={t('close')}>
          <Ico name="x" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-brand-500/50 bg-brand-500/10 p-3">
      <Icon3D name="call" tone="amber" size="sm" />
      <div className="min-w-0 flex-1">
        <div className="font-black">{t('notifPromptTitle')}</div>
        <div className="text-xs text-zinc-600 dark:text-zinc-300">{t(promptBody[target.role])}</div>
      </div>
      <div className="flex gap-2">
        <Button
          size="sm"
          onClick={async () => {
            await push.enable();
            const p = typeof Notification !== 'undefined' ? Notification.permission : 'default';
            if (p === 'granted') toast(t('notifOnToast'));
            else if (p === 'denied') toast(t('notifDenied'), 'err');
          }}
        >
          <Ico name="call" /> {t('notifEnable')}
        </Button>
        <Button size="sm" variant="ghost" disabled={push.busy} onClick={() => (localStorage.setItem(DISMISS + target.role, '1'), setHidden(true))}>
          {t('notifLater')}
        </Button>
      </div>
    </div>
  );
}

/** Settings-menu control: on/off toggle (locked while updating) + clear status / help. */
export function NotificationSetting({ target }: { target: PushRole }) {
  const { t, lang, toast } = usePrefs();
  const push = usePush(target, lang);
  const [diag, setDiag] = useState<DiagStep[] | null>(null);
  const stepLabel: Record<DiagStep['id'], I18nKey> = {
    support: 'diagSupport',
    permission: 'diagPermission',
    worker: 'diagWorker',
    subscription: 'diagSubscription',
    server: 'diagServer',
    local: 'diagLocal',
    push: 'diagPush',
  };
  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-zinc-500">
        <Ico name="call" size={12} /> {t('notifications')}
      </div>
      {push.status === 'unsupported' ? (
        <p className="text-xs text-zinc-500">{t('notifUnsupported')}</p>
      ) : push.status === 'ios-install' ? (
        <p className="text-xs text-zinc-500">{t('notifIosInstall')}</p>
      ) : push.status === 'denied' ? (
        <p className="text-xs text-red-600 dark:text-red-400">{t('notifDeniedHelp')}</p>
      ) : (
        <Toggle
          checked={push.on}
          disabled={push.busy}
          label={push.on ? t('notifOn') : t('notifOff')}
          onChange={async (v) => {
            if (v) {
              await push.enable();
              const p = Notification.permission;
              if (p === 'granted') toast(t('notifOnToast'));
              else if (p === 'denied') toast(t('notifDenied'), 'err');
            } else {
              await push.disable();
              toast(t('notifOffToast'), 'info');
            }
          }}
        />
      )}
      {push.on && (
        <Button
          size="sm"
          variant="ghost"
          className="mt-2 w-full"
          onClick={async () => {
            const steps = await diagnosePush(target, lang);
            setDiag(steps);
            const allOk = steps.every((s) => s.ok);
            toast(allOk ? t('notifTestSent') : t('notifTestFailed'), allOk ? 'ok' : 'err');
          }}
        >
          <Ico name="call" size={14} /> {t('notifTest')}
        </Button>
      )}
      {diag && (
        // step-by-step result: tells exactly where an alert gets lost
        <ul className="mt-2 space-y-1 rounded-xl bg-zinc-100 p-2 text-[11px] dark:bg-zinc-800">
          {diag.map((s) => (
            <li key={s.id} className="flex items-start gap-1.5">
              <Ico name={s.ok ? 'check' : 'x'} size={12} className={s.ok ? 'mt-0.5 text-emerald-500' : 'mt-0.5 text-red-500'} />
              <span className="font-bold">{t(stepLabel[s.id])}</span>
              <span className="num ms-auto truncate text-zinc-500" dir="ltr" title={s.detail}>
                {s.detail}
              </span>
            </li>
          ))}
          {diag.find((s) => s.id === 'server' && !s.ok)?.detail.includes('UNAUTHORIZED') && (
            <li className="pt-1 text-amber-700 dark:text-amber-300">{t('diagHintSession')}</li>
          )}
          {diag.every((s) => s.ok) && <li className="pt-1 text-zinc-500">{t('diagHintOs')}</li>}
        </ul>
      )}
    </div>
  );
}
