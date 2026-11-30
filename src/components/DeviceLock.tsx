'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { alamiConfig } from '@/config/alami.config';
import { disableLock, enableLock, getLock, isLockOn, lockSupported, setIdleHours, shouldLock, touch, verifyLock, type LockScope } from '@/lib/deviceLock';
import { cx } from '@/lib/format';
import { usePrefs } from './Providers';
import { Ico, Icon3D } from './Icon';
import { ActionButton, Button, Toggle } from './ui';

/**
 * Lock screen for one scope. Renders nothing unless the user enabled the lock in Settings
 * AND the device stayed idle longer than the chosen hours. Activity is tracked locally only.
 */
export function DeviceLockGate({ scope, onFallback }: { scope: LockScope; onFallback?: () => unknown }) {
  const { t, toast } = usePrefs();
  const [locked, setLocked] = useState(false);
  const [failed, setFailed] = useState(false);
  const lastWrite = useRef(0);

  const check = useCallback(() => {
    if (shouldLock(scope)) setLocked(true);
  }, [scope]);

  useEffect(() => {
    check();
    const activity = () => {
      if (locked || !isLockOn(scope)) return;
      if (Date.now() - lastWrite.current < 30_000) return; // throttle
      lastWrite.current = Date.now();
      touch(scope);
    };
    const vis = () => {
      if (document.visibilityState === 'hidden') {
        if (!locked && isLockOn(scope)) touch(scope); // leaving: start the idle clock now
      } else check();
    };
    const id = setInterval(check, 60_000);
    window.addEventListener('pointerdown', activity, { passive: true });
    window.addEventListener('keydown', activity);
    window.addEventListener('scroll', activity, { passive: true });
    document.addEventListener('visibilitychange', vis);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(id);
      window.removeEventListener('pointerdown', activity);
      window.removeEventListener('keydown', activity);
      window.removeEventListener('scroll', activity);
      document.removeEventListener('visibilitychange', vis);
      window.removeEventListener('focus', check);
    };
  }, [scope, locked, check]);

  if (!locked) return null;

  const unlock = async () => {
    const r = await verifyLock(scope);
    if (r === 'ok') {
      setFailed(false);
      setLocked(false);
    } else if (r === 'unavailable') {
      toast(t('lockUnavailable'), 'info'); // never block access
      setLocked(false);
    } else setFailed(true);
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="alami-lock-title" className="fixed inset-0 z-[95] flex items-center justify-center bg-zinc-950/85 p-6 backdrop-blur-xl">
      <div className="w-full max-w-xs space-y-4 text-center text-white">
        <div className="flex justify-center">
          <Icon3D name="lock" tone="amber" size="xl" />
        </div>
        <h2 id="alami-lock-title" className="text-2xl font-black">
          {t('lockedTitle')}
        </h2>
        <p className="text-sm text-zinc-300">{failed ? t('unlockRetry') : t('lockedBody')}</p>
        <Button size="lg" className="w-full" onClick={unlock}>
          <Ico name="key" /> {t('unlock')}
        </Button>
        {onFallback && (
          <ActionButton
            onClick={async () => {
              if (scope === 'customer') disableLock(scope);
              setLocked(false);
              await onFallback();
            }}
            className="w-full rounded-xl py-2 text-sm font-bold text-zinc-300 underline-offset-2 hover:underline"
          >
            {scope === 'customer' ? t('lockFallbackCustomer') : t('lockFallbackStaff')}
          </ActionButton>
        )}
      </div>
    </div>
  );
}

/** Settings-menu control: OFF by default, explicit opt-in, idle time choice, clean unsupported message. */
export function DeviceLockSetting({ scope }: { scope: LockScope }) {
  const { t, toast } = usePrefs();
  const [supported, setSupported] = useState<boolean | null>(null);
  const [on, setOn] = useState(false);
  const [hours, setHours] = useState<number>(alamiConfig.deviceLock.defaultIdleHours);

  useEffect(() => {
    lockSupported().then(setSupported);
    const s = getLock(scope);
    setOn(!!s);
    if (s) setHours(s.idleHours);
  }, [scope]);

  return (
    <div>
      <div className="mb-1 flex items-center gap-1.5 text-xs font-bold text-zinc-500">
        <Ico name="lock" size={12} /> {t('lockTitle')}
      </div>
      {supported === false ? (
        <p className="text-xs text-zinc-500">{t('lockUnsupported')}</p>
      ) : (
        <>
          <Toggle
            checked={on}
            disabled={supported === null}
            label={on ? t('notifOn') : t('notifOff')}
            onChange={async (v) => {
              if (v) {
                const r = await enableLock(scope, hours);
                if (r === 'ok') {
                  setOn(true);
                  toast(t('lockOnToast'));
                } else if (r === 'unsupported') {
                  setSupported(false);
                } else toast(t('lockCancelled'), 'info');
              } else {
                disableLock(scope);
                setOn(false);
                toast(t('lockOffToast'), 'info');
              }
            }}
          />
          <p className="mt-1 text-[11px] text-zinc-500">{t('lockHint')}</p>
          {on && (
            <div className="mt-2 flex items-center gap-2 text-xs">
              <span className="font-bold text-zinc-500">{t('lockAfter')}</span>
              <div className="flex gap-1 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-800">
                {alamiConfig.deviceLock.idleHoursOptions.map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => {
                      setHours(h);
                      setIdleHours(scope, h);
                    }}
                    className={cx('num rounded-lg px-2.5 py-1 font-black', hours === h ? 'btn3d-soft-active' : 'text-zinc-500')}
                  >
                    {h} {t('hoursShort')}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
