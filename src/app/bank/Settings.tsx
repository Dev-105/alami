'use client';
import { useEffect, useState } from 'react';
import { disableLock, enableLock, getLock, lockSupported, setIdleHours } from '@/lib/deviceLock';
import { alamiConfig } from '@/config/alami.config';
import type { usePush } from '@/lib/push';
import { Line, Seg, useBank, type LineName } from './kit';
import type { BankLang } from './strings';

export const LANGS: [BankLang, string][] = [
  ['darja', 'الدارجة'],
  ['ar', 'العربية'],
  ['fr', 'Français'],
];

export function Settings({ push, ownerMode, install, onLogout }: { push: ReturnType<typeof usePush>; ownerMode: boolean; install: (() => void) | null; onLogout: () => void }) {
  const { b, lang, setLang, theme, setTheme, hidden, setHidden } = useBank();
  const [lock, setLock] = useState<number | null>(null);
  const [canLock, setCanLock] = useState(true);
  const [how, setHow] = useState(false);
  useEffect(() => {
    setLock(getLock('bank')?.idleHours ?? null);
    void lockSupported().then(setCanLock);
  }, []);

  return (
    <>
      <h1 className="bk-h1">{b('settings')}</h1>

      <section className="grid gap-3">
        <Title icon="globe">{b('language')}</Title>
        <Seg value={lang} onChange={setLang} items={LANGS} />
      </section>
      <section className="grid gap-3">
        <Title icon="moon">{b('look')}</Title>
        <Seg value={theme} onChange={setTheme} items={[['dark', b('dark')], ['light', b('light')]]} />
      </section>

      <section className="bk-card bk-list px-5">
        <Switch icon="eyeOff" label={b('hide')} sub={b('hideSub')} on={hidden} onChange={setHidden} />
        {!ownerMode && (
          <Switch
            icon="bell"
            label={b('notify')}
            sub={push.status === 'denied' ? b('notifyNo') : push.status === 'ios-install' ? b('notifyIos') : b('notifySub')}
            on={push.on}
            disabled={push.busy || ['denied', 'ios-install', 'unsupported'].includes(push.status)}
            onChange={(v) => void (v ? push.enable() : push.disable())}
          />
        )}
        {!ownerMode && (
          <Switch
            icon="lock"
            label={b('lock')}
            sub={canLock ? b('lockSub', { h: lock ?? alamiConfig.deviceLock.defaultIdleHours }) : b('lockNo')}
            on={lock !== null}
            disabled={!canLock && lock === null}
            onChange={async (v) => {
              if (!v) disableLock('bank');
              else await enableLock('bank', alamiConfig.deviceLock.defaultIdleHours);
              setLock(getLock('bank')?.idleHours ?? null);
            }}
          />
        )}
        {!ownerMode && lock !== null && (
          <div className="py-4">
            <Seg
              value={String(lock)}
              onChange={(v) => (setIdleHours('bank', Number(v)), setLock(Number(v)))}
              items={alamiConfig.deviceLock.idleHoursOptions.map((h) => [String(h), `${h} h`] as [string, string])}
            />
          </div>
        )}
      </section>

      <section className="bk-card bk-list px-5">
        <button className="bk-row" onClick={() => (install ? install() : setHow(true))}>
          <Line n="phone" className="bk-accent" />
          <span className="flex-1">
            <span className="block font-bold">{b('install')}</span>
            <span className="bk-soft block text-sm">{how ? b('installHow') : b('installSub')}</span>
          </span>
        </button>
      </section>

      {!ownerMode && (
        <button className="bk-cta bk-cta-2" onClick={onLogout}>
          <Line n="logout" className="bk-accent" /> {b('logout')}
        </button>
      )}
    </>
  );
}

function Title({ icon, children }: { icon: LineName; children: React.ReactNode }) {
  return (
    <h2 className="flex items-center gap-2 font-bold">
      <Line n={icon} className="bk-accent" /> {children}
    </h2>
  );
}

function Switch({ icon, label, sub, on, disabled, onChange }: { icon: LineName; label: string; sub?: string; on: boolean; disabled?: boolean; onChange: (v: boolean) => unknown }) {
  return (
    <button className="bk-row" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)}>
      <Line n={icon} className="bk-accent" />
      <span className="min-w-0 flex-1">
        <span className="block font-bold">{label}</span>
        {sub && <span className="bk-soft block text-sm">{sub}</span>}
      </span>
      <span className="bk-sw" style={disabled ? { opacity: 0.4 } : undefined} />
    </button>
  );
}
