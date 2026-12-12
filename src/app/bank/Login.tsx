'use client';
import { useEffect, useState } from 'react';
import { apiPost } from '@/lib/api';
import { touch, verifyLock } from '@/lib/deviceLock';
import { clearSnapshots } from '@/lib/offline';
import { bankError, type BankKey } from './strings';
import { Line, Seg, useBank } from './kit';
import { LANGS } from './Settings';

const WHO = 'alami-bank-id';
type Who = { login: string; name: string };
const readWho = (): Who | null => {
  try {
    const w = JSON.parse(localStorage.getItem(WHO) || 'null');
    return w?.login ? w : null;
  } catch {
    return null;
  }
};

/**
 * The bank's sign-in: ID + password from the owner. Also the lock screen of a phone that is
 * still signed in (`locked`): then the fingerprint is enough.
 */
export function Login({ locked, onDone }: { locked: boolean; onDone: () => void }) {
  const { b, lang, setLang } = useBank();
  const [who, setWho] = useState<Who | null>(null);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [help, setHelp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<BankKey | null>(null);
  useEffect(() => {
    const w = readWho();
    setWho(w);
    setLogin(w?.login ?? '');
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await apiPost<{ name: string }>('/api/bank/login', { login: login.trim(), password });
      localStorage.setItem(WHO, JSON.stringify({ login: login.trim(), name: r.name }));
      clearSnapshots(); // never show another barber's cached money
      touch('bank');
      onDone();
    } catch (x) {
      setErr(bankError(x));
      setPassword('');
      setBusy(false);
    }
  }

  async function finger() {
    setErr(null);
    const r = await verifyLock('bank');
    if (r === 'ok') onDone();
    else if (r === 'unavailable') setErr('eFinger');
  }

  return (
    <div className="bk-login">
      <p className="bk-name">{b('bank')}</p>
      <form className="bk-login-card" onSubmit={submit}>
        {who && (
          <button
            type="button"
            className="bk-icon bk-switch"
            aria-label={b('switchUser')}
            onClick={() => {
              localStorage.removeItem(WHO);
              setWho(null);
              setLogin('');
            }}
          >
            <Line n="users" size={28} />
          </button>
        )}
        <span className="bk-avatar">{who ? who.name.slice(0, 2) : <Line n="user" size={34} />}</span>
        <h1 className="bk-h1 text-center">
          {b('welcome')} {who?.name}
        </h1>
        {!who && <input className="bk-field" aria-label={b('id')} placeholder={b('id')} autoComplete="username" autoCapitalize="none" value={login} onChange={(e) => setLogin(e.target.value)} maxLength={60} required />}
        <div className="relative">
          <input
            className="bk-field bk-field-eye"
            type={show ? 'text' : 'password'}
            aria-label={b('password')}
            placeholder={b('password')}
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={40}
            required
          />
          <button type="button" className="bk-icon bk-eye" aria-label={b(show ? 'hidePass' : 'showPass')} onClick={() => setShow(!show)}>
            <Line n={show ? 'eyeOff' : 'eye'} />
          </button>
        </div>
        {err && (
          <div className="bk-err" role="alert">
            {b(err)}
          </div>
        )}
        <button className="bk-cta" disabled={busy || !login.trim() || !password}>
          {busy ? <span className="bk-spin" /> : b('login')}
        </button>
        {locked && (
          <>
            <div className="bk-or">{b('or')}</div>
            <button type="button" className="bk-finger" aria-label={b('finger')} onClick={() => void finger()}>
              <Line n="finger" size={38} />
            </button>
          </>
        )}
        <button type="button" className="bk-accent min-h-11 font-bold" onClick={() => setHelp(true)}>
          {b('forgot')}
        </button>
        {help && <p className="bk-soft text-center">{b('forgotHelp')}</p>}
      </form>
      <div className="w-full max-w-xs">
        <Seg value={lang} onChange={setLang} items={LANGS} />
      </div>
    </div>
  );
}
