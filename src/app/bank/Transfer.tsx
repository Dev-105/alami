'use client';
import { useState } from 'react';
import { apiPost } from '@/lib/api';
import { cx } from '@/lib/format';
import { bankError, type BankKey } from './strings';
import { Amount, Head, Line, Seg, Sheet, useBank, type BankData, type Mate } from './kit';

const FAV = 'alami-bank-favs';
const readFavs = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(FAV) || '[]');
  } catch {
    return [];
  }
};

/** Request id for a transfer (randomUUID only exists on https / localhost). */
function newKey() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const STEPS: BankKey[] = ['step1', 'step2', 'step3', 'step4'];

/** Transfer to another barber in four small steps: who → how much → why → confirm. */
export function Transfer({ data, offline, onExit, onHistory, onDone }: { data: BankData; offline: boolean; onExit: () => void; onHistory: () => void; onDone: () => unknown }) {
  const { b } = useBank();
  const [key] = useState(newKey); // same key on a retry → the money can never move twice
  const [step, setStep] = useState(0);
  const [tab, setTab] = useState<'fresh' | 'favs'>('fresh');
  const [favs, setFavs] = useState(readFavs);
  const [list, setList] = useState(false);
  const [to, setTo] = useState<Mate | null>(null);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<BankKey | null>(null);
  const [done, setDone] = useState(false);

  const n = Math.round((Number(amount.replace(',', '.')) || 0) * 100) / 100;
  const over = n > data.balance;
  const ready = [!!to, n > 0 && !over, !!reason.trim(), !offline && !busy][step];
  const starred = data.barbers.filter((x) => favs.includes(x.id));

  const star = (id: string) => {
    const next = favs.includes(id) ? favs.filter((x) => x !== id) : [...favs, id];
    setFavs(next);
    localStorage.setItem(FAV, JSON.stringify(next));
  };

  async function go() {
    if (!ready) return;
    if (step < 3) return setStep(step + 1);
    setBusy(true);
    setErr(null);
    try {
      await apiPost('/api/bank', { key, to: to!.id, amount: n, reason: reason.trim() });
      setDone(true);
      void onDone();
    } catch (e) {
      setErr(bankError(e));
    } finally {
      setBusy(false);
    }
  }

  if (done)
    return (
      <div className="bk-flow">
        <div className="grid place-content-center justify-items-center gap-3 text-center">
          <span className="grid h-24 w-24 place-items-center rounded-full" style={{ background: '#9fdcbf', color: '#0d3b26' }}>
            <Line n="check" size={48} />
          </span>
          <h1 className="bk-h1">{b('sent')}</h1>
          <Amount n={n} always className="text-4xl" />
          <p className="bk-soft">{to?.display_name}</p>
        </div>
        <div className="bk-foot">
          <button className="bk-cta" onClick={onExit}>
            {b('close')}
          </button>
        </div>
      </div>
    );

  const person = (x: Mate, onPick: () => void) => (
    <div key={x.id} className="flex items-center gap-1">
      <button type="button" className="bk-pick min-w-0 flex-1" onClick={onPick}>
        <span className="bk-ava">{x.display_name.slice(0, 1)}</span>
        <span className="min-w-0">
          <span className="block truncate text-[1.1rem]">{x.display_name}</span>
          {x.branch?.name && <span className="bk-soft block truncate text-sm font-medium">{x.branch.name}</span>}
        </span>
      </button>
      <button type="button" className="bk-icon" aria-label={b('addFav')} aria-pressed={favs.includes(x.id)} onClick={() => star(x.id)}>
        <Line n="star" fill={favs.includes(x.id)} />
      </button>
    </div>
  );

  return (
    <form
      className="bk-flow"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      <div className="grid content-start gap-7">
        <Head title={b('transfer')} onBack={() => (busy ? undefined : step ? (setErr(null), setStep(step - 1)) : onExit())}>
          <button type="button" className="bk-icon" aria-label={b('ops')} onClick={onHistory}>
            <Line n="history" size={27} />
          </button>
        </Head>

        <div className="flex items-center gap-5">
          <Ring step={step + 1} />
          <div>
            <div className="bk-h2">{b(STEPS[step])}</div>
            <div className="bk-soft">{step < 3 ? b('next', { s: b(STEPS[step + 1]) }) : b('last')}</div>
          </div>
        </div>

        {step === 0 && (
          <>
            <Seg value={tab} onChange={setTab} items={[['fresh', b('fresh')], ['favs', b('favs')]]} />
            <div className="bk-pick">
              <span className="bk-ava">
                <Line n="wallet" />
              </span>
              <span>
                <span className="block">{b('main')}</span>
                <span className="bk-soft block text-sm font-medium">
                  {data.salon} · {b('chair')} {data.chair}
                </span>
                <Amount n={data.balance} className="bk-ok text-[1.15rem]" />
              </span>
            </div>
            <div className="grid gap-3">
              <div className="font-bold">{b('who')}</div>
              {tab === 'fresh' ? (
                <button type="button" className="bk-pick" onClick={() => setList(true)}>
                  {to && <span className="bk-ava">{to.display_name.slice(0, 1)}</span>}
                  <span className="min-w-0 flex-1 truncate text-[1.1rem]">{to?.display_name ?? b('choose')}</span>
                  <Line n="next" className="bk-accent bk-flip" />
                </button>
              ) : starred.length ? (
                starred.map((x) => (
                  <div key={x.id} style={to?.id === x.id ? { outline: '2px solid var(--accent)', borderRadius: 20 } : undefined}>
                    {person(x, () => setTo(x))}
                  </div>
                ))
              ) : (
                <p className="bk-note bk-soft">{b('noFavs')}</p>
              )}
            </div>
          </>
        )}

        {step === 1 && (
          <div className="grid gap-4">
            <input
              className="bk-input bk-input-big"
              inputMode="decimal"
              aria-label={b('amount')}
              placeholder="0"
              value={amount}
              onChange={(e) => /^\d{0,7}([.,]\d{0,2})?$/.test(e.target.value) && setAmount(e.target.value)}
              dir="ltr"
              autoFocus
            />
            <p className={cx('text-center font-semibold', over ? 'bk-accent' : 'bk-soft')}>
              {over ? `${b('over')} · ` : ''}
              {b('available', { a: '' })}
              <Amount n={data.balance} />
            </p>
            <div className="grid grid-cols-4 gap-2">
              {[50, 100, 200].map((x) => (
                <button key={x} type="button" className="bk-cta bk-cta-2" disabled={x > data.balance} onClick={() => setAmount(String(x))}>
                  {x}
                </button>
              ))}
              <button type="button" className="bk-cta bk-cta-2" onClick={() => setAmount(String(data.balance))}>
                {b('all')}
              </button>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="grid gap-4">
            <input className="bk-input" aria-label={b('reason')} placeholder={b('reasonPh')} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
            <div className="grid gap-2">
              {(['r1', 'r2', 'r3'] as const).map((r) => (
                <button key={r} type="button" className="bk-cta bk-cta-2" onClick={() => setReason(b(r))}>
                  {b(r)}
                </button>
              ))}
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="bk-card bk-list px-5">
            <Info k="from" v={data.name} />
            <Info k="to" v={to?.display_name ?? ''} />
            <Info k="reason" v={reason} />
            <div className="bk-row justify-between">
              <span className="bk-soft">{b('amount')}</span>
              <Amount n={n} always className="text-[1.9rem]" />
            </div>
          </div>
        )}
        {err && <div className="bk-err">{b(err)}</div>}
        {offline && <div className="bk-err">{b('offline')}</div>}
      </div>
      <div className="bk-foot">
        <button className="bk-cta" disabled={!ready}>
          {busy ? <span className="bk-spin" /> : b(step === 3 ? 'send' : 'go')}
        </button>
      </div>

      {list && (
        <Sheet onClose={() => setList(false)}>
          <h2 className="bk-h1">{b('choose')}</h2>
          {data.barbers.length ? data.barbers.map((x) => person(x, () => (setTo(x), setList(false)))) : <p className="bk-soft">{b('noBarbers')}</p>}
        </Sheet>
      )}
    </form>
  );
}

function Info({ k, v }: { k: BankKey; v: string }) {
  const { b } = useBank();
  return (
    <div className="bk-row justify-between">
      <span className="bk-soft">{b(k)}</span>
      <span className="min-w-0 break-words text-end text-[1.1rem] font-bold">{v}</span>
    </div>
  );
}

function Ring({ step }: { step: number }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid h-20 w-20 shrink-0 place-items-center">
      <svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--ring)" strokeWidth="6" />
        <circle cx="40" cy="40" r={r} fill="none" stroke="var(--accent)" strokeWidth="6" strokeDasharray={`${(c * step) / 4} ${c}`} />
      </svg>
      <b dir="ltr">{step} / 4</b>
    </span>
  );
}

/** "تسليم رصيد": the whole balance goes to the owner, who hands it over in cash. */
export function CashSheet({ data, offline, onClose, onDone }: { data: BankData; offline: boolean; onClose: () => void; onDone: () => unknown }) {
  const { b } = useBank();
  const [key] = useState(newKey);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<BankKey | null>(null);
  const [sent, setSent] = useState<number | null>(null);
  return (
    <Sheet onClose={onClose} locked={busy}>
      <h2 className="bk-h1">{b(sent === null ? 'cashGo' : 'cashDone')}</h2>
      <div className="bk-note grid gap-1">
        <span className="bk-soft">{b(sent === null ? 'whole' : 'dueWait')}</span>
        <Amount n={sent ?? data.balance} always className="text-end text-[2.2rem]" />
      </div>
      {sent === null && <p className="bk-soft">{b('cashHint')}</p>}
      {err && <div className="bk-err">{b(err)}</div>}
      {sent === null && (
        <button
          className="bk-cta"
          disabled={busy || offline}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              const r = await apiPost<{ amount: number }>('/api/bank', { key, to: 'owner' });
              setSent(r.amount);
              void onDone();
            } catch (e) {
              setErr(bankError(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? <span className="bk-spin" /> : b('cashGo')}
        </button>
      )}
      <button className="bk-cta bk-cta-2" disabled={busy} onClick={onClose}>
        {b(sent === null ? 'back' : 'close')}
      </button>
    </Sheet>
  );
}
