'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePrefs } from '@/components/Providers';
import { Badge, Button, Card, Field, Input, Modal, Textarea } from '@/components/ui';
import { Ico, Icon3D, type IconName } from '@/components/Icon';
import { apiPost } from '@/lib/api';
import { cx, money } from '@/lib/format';
import { useNow } from '@/lib/hooks';
import type { GameKind, GameReward, StoreProduct } from '@/lib/types';
import { RedeemModal, RedemptionQrModal } from './Store';
import { SatisfactionPicker } from './Complaint';

/* -------------------------------------------------------------------------- types */
export interface PublicGame {
  id: string;
  kind: GameKind;
  title: string;
  description: string | null;
  starts_at: string | null;
  ends_at: string | null;
  show_countdown: boolean;
  reward_type: 'service' | 'item' | 'percent' | 'coins';
  reward_value: number;
  reward_label: string | null;
  require_phone: boolean;
  max_winners: number;
  winners_left: number;
  prizes: { label: string; win: boolean }[];
  questions: { q: string; options: string[]; multi: boolean }[];
  drawn: boolean;
  entries: number;
  eligible?: boolean;
  played?: boolean;
  won?: boolean;
  prize?: string | null;
}

export interface LoyaltyInfo {
  hasPhone: boolean;
  coins: number | null;
  products: StoreProduct[];
  reward: GameReward | null;
  feedbackDone: boolean;
  /** points of the visit itself (+15 after every completed cut) */
  visitCoins?: number;
  /** owner's switch (absent in old cached copies = ON) */
  points?: boolean;
  coinsAwarded: number | null;
  paidMismatch: boolean;
  canFeedback: boolean;
}

type PlayResult = {
  won: boolean;
  /** won without a turn → saved on the customer for the next visit */
  saved?: boolean;
  qualified: boolean;
  entered: boolean;
  reward: GameReward | null;
  winnersLeft: number;
  segment: number;
  boxes?: { label: string; win: boolean }[];
};

const KIND_ICON: Record<GameKind, IconName> = { wheel: 'wheel', raffle: 'dice', scratch: 'magic', quiz: 'question', giftbox: 'gift' };
const KIND_LABEL = { wheel: 'gameWheel', raffle: 'gameRaffle', scratch: 'gameScratch', quiz: 'gameQuiz', giftbox: 'gameGiftbox' } as const;

export function prizeText(g: Pick<PublicGame, 'reward_type' | 'reward_value' | 'reward_label'>, coinsWord: string) {
  if (g.reward_label) return g.reward_label;
  if (g.reward_type === 'percent') return `-${g.reward_value}%`;
  if (g.reward_type === 'coins') return `+${g.reward_value} ${coinsWord}`;
  return '';
}
/** headline prize for a game card: the multi-outcome games list their prizes */
function headline(g: PublicGame, coinsWord: string) {
  const wins = (g.prizes ?? []).filter((p) => p.win).map((p) => p.label);
  if (wins.length > 1) return wins.slice(0, 2).join(' · ') + (wins.length > 2 ? ' …' : '');
  return wins[0] || prizeText(g, coinsWord);
}

/** Data cached by an older version may miss newer fields – fill them so nothing crashes. */
function normalizeGame(g: PublicGame): PublicGame {
  return {
    ...g,
    prizes: Array.isArray(g.prizes) ? g.prizes : [],
    questions: Array.isArray(g.questions) ? g.questions.map((q) => ({ ...q, options: q.options ?? [], multi: !!q.multi })) : [],
    drawn: !!g.drawn,
    entries: g.entries ?? 0,
    winners_left: g.winners_left ?? 0,
  };
}

/* -------------------------------------------------------------------------- countdown */
function useCountdown(target: string | null) {
  const now = useNow(1000);
  if (!target) return null;
  const ms = Date.parse(target) - now;
  if (ms <= 0) return null;
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const hh = String(Math.floor((s % 86400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${d ? `${d}d ` : ''}${hh}:${mm}:${ss}`;
}

export function GameCountdown({ g }: { g: Pick<PublicGame, 'starts_at' | 'ends_at' | 'show_countdown' | 'kind'> }) {
  const { t } = usePrefs();
  const toStart = useCountdown(g.starts_at);
  const toEnd = useCountdown(g.ends_at);
  if (!g.show_countdown) return null;
  if (toStart) return <span className="game-chip"><Ico name="hourglass" size={11} /> {t('gameStartsIn')} <span className="num" dir="ltr">{toStart}</span></span>;
  if (toEnd)
    return (
      <span className="game-chip game-chip-hot">
        <Ico name="stopwatch" size={11} /> {g.kind === 'raffle' ? t('raffleDrawIn') : t('gameEndsIn')} <span className="num" dir="ltr">{toEnd}</span>
      </span>
    );
  return null;
}

/* -------------------------------------------------------------------------- salon teaser */
export function GamesTeaser({ games }: { games: PublicGame[] }) {
  games = games.map(normalizeGame);
  const { t } = usePrefs();
  const live = games.filter((g) => !(g.kind === 'raffle' && g.drawn));
  if (!live.length) return null;
  return (
    <section className="anim-in">
      <h2 className="mb-2 flex items-center gap-2 text-lg font-extrabold">
        <span className="game-icon game-icon-sm"><Ico name="trophy" size={16} /></span> {t('gamesTitle')}
      </h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {live.map((g) => (
          <div key={g.id} className="game-card rounded-3xl p-4">
            <div className="flex items-center gap-2">
              <span className="game-icon"><Ico name={KIND_ICON[g.kind]} size={20} /></span>
              <span className="flex-1 font-black">{g.title}</span>
            </div>
            <div className="mt-2 text-sm font-black text-amber-300">{headline(g, t('coins'))}</div>
            {g.description && <p className="mt-1 text-xs opacity-80">{g.description}</p>}
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
              <GameCountdown g={g} />
              <span className="game-chip">{t('winnersLeft', { n: g.winners_left })}</span>
            </div>
            <p className="mt-2 text-[11px] opacity-70">{t('gamesHowTo')}</p>
          </div>
        ))}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------- play */
export type PlayFn = (gameId: string, extra?: Record<string, unknown>) => Promise<PlayResult>;

/** Ticket page: games played through this ticket. */
export function GamesPanel({ code, games, onPlayed }: { code: string; games: PublicGame[]; onPlayed: () => void }) {
  const play: PlayFn = (gameId, extra = {}) => apiPost<PlayResult>(`/api/public/tickets/${code}`, { action: 'play', gameId, ...extra });
  return <GamesList games={games} play={play} onPlayed={onPlayed} />;
}

function GamesList({ games, play, onPlayed, header = true }: { games: PublicGame[]; play: PlayFn; onPlayed: () => void; header?: boolean }) {
  games = games.map(normalizeGame);
  const { t } = usePrefs();
  const [playing, setPlaying] = useState<string | null>(null);
  if (!games.length) return null;
  return (
    <section className="games-section anim-in space-y-3">
      {header && (
        <h2 className="games-title flex items-center gap-2 text-lg font-black">
          <span className="game-icon game-icon-sm"><Ico name="trophy" size={16} /></span> {t('gamesTitle')}
        </h2>
      )}
      <div className="grid gap-4">
        {games.map((g) =>
          g.kind === 'raffle' ? (
            <RaffleCard key={g.id} play={play} g={g} onEntered={onPlayed} />
          ) : (
            <GameTile
              key={g.id}
              g={g}
              open={playing === g.id}
              onPlay={() => setPlaying(g.id)}
              stage={
                playing === g.id ? (
                  <GameStage
                    play={play}
                    game={g}
                    onClose={() => {
                      setPlaying(null);
                      onPlayed();
                    }}
                  />
                ) : null
              }
            />
          ),
        )}
      </div>
    </section>
  );
}

/** Big, lively countdown ("كرونو") until a locked game opens. */
function Chrono({ to }: { to: string }) {
  const { t } = usePrefs();
  const now = useNow(1000);
  const ms = Math.max(0, Date.parse(to) - now);
  const s = Math.floor(ms / 1000);
  const parts = [
    { v: Math.floor(s / 86400), l: t('chronoDays') },
    { v: Math.floor((s % 86400) / 3600), l: t('chronoHours') },
    { v: Math.floor((s % 3600) / 60), l: t('chronoMinutes') },
    { v: s % 60, l: t('chronoSeconds') },
  ].filter((p, i) => i > 0 || p.v > 0);
  return (
    <div className="chrono" aria-live="off">
      <div className="chrono-label">
        <Ico name="stopwatch" size={12} /> {t('chronoOpensIn')}
      </div>
      <div className="chrono-digits" dir="ltr">
        {parts.map((p, i) => (
          <div key={i} className="chrono-cell">
            {/* the key changes every tick → the digit flips in */}
            <span key={`${i}-${p.v}`} className="chrono-num num">
              {String(p.v).padStart(2, '0')}
            </span>
            <span className="chrono-unit">{p.l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function GameTile({ g, onPlay, open, stage }: { g: PublicGame; onPlay: () => void; open: boolean; stage: React.ReactNode }) {
  const { t } = usePrefs();
  const locked = !!g.starts_at && Date.parse(g.starts_at) > Date.now();
  return (
    <div className={cx('game-card rounded-3xl p-4', `game-${g.kind}`, locked && 'game-locked', open && 'game-open', g.played && !g.won && 'game-played', g.won && 'flame-card')}>
      <div className="flex items-center gap-3">
        <span className="game-icon">
          <Ico name={locked ? 'lock' : KIND_ICON[g.kind]} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="game-kind">{t(KIND_LABEL[g.kind])}</div>
          <div className="truncate text-lg font-black">{g.title}</div>
        </div>
        {g.played && !g.won ? (
          <span className="game-played-tag">
            <Ico name="check" size={12} /> {t('playedDone')}
          </span>
        ) : locked ? (
          <span className="game-upcoming-tag">
            <Ico name="hourglass" size={12} /> {t('upcomingTag')}
          </span>
        ) : (
          <span className="game-prize">{headline(g, t('coins'))}</span>
        )}
      </div>
      {g.description && <p className="mt-2 text-xs text-amber-100/70">{g.description}</p>}

      {locked ? (
        <Chrono to={g.starts_at!} />
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          <GameCountdown g={g} />
          <span className="game-chip">
            <Ico name="trophy" size={11} /> {t('winnersLeft', { n: g.winners_left })}
          </span>
        </div>
      )}

      {stage ? (
        <div className="game-stage anim-in mt-4">{stage}</div>
      ) : (
        <div className="mt-4">
          {locked ? null : g.played ? (
            <span className={cx('text-sm font-black', g.won ? 'text-amber-300' : 'text-amber-100/60')}>
              {g.won ? <><Ico name="trophy" /> {t('youWon')}: {g.prize}</> : t('alreadyPlayed')}
            </span>
          ) : !g.eligible ? (
            <span className="text-xs text-amber-100/70"><Ico name="lock" size={11} /> {g.require_phone ? t('gameNeedsPhoneOrService') : t('gameNotEligible')}</span>
          ) : g.winners_left <= 0 ? (
            <span className="text-xs text-amber-100/60">{t('gameNoPrizesLeft')}</span>
          ) : (
            <button onClick={onPlay} className="game-play-btn">
              <Ico name="play" /> {t('playNow')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ---- raffle: entry card (participation · countdown to the draw · eligibility) */
function RaffleCard({ play, g, onEntered }: { play: PlayFn; g: PublicGame; onEntered: () => void }) {
  const { t, toast, errText } = usePrefs();
  const started = !g.starts_at || Date.parse(g.starts_at) <= Date.now();
  const locked = !started;
  const steps: { ok: boolean; label: string }[] = [
    { ok: !!g.eligible || !!g.played, label: t('raffleEligible') },
    { ok: !!g.played, label: t('raffleEntered') },
    { ok: g.drawn, label: t('raffleDrawn') },
  ];
  return (
    <div className={cx('game-card game-raffle rounded-3xl p-4', locked && 'game-locked', g.played && !g.won && 'game-played', g.won && 'flame-card')}>
      <div className="flex items-center gap-3">
        <span className="game-icon">
          <Ico name={locked ? 'lock' : 'dice'} size={20} />
        </span>
        <div className="min-w-0 flex-1">
          <div className="game-kind">{t('gameRaffle')}</div>
          <div className="truncate text-lg font-black">{g.title}</div>
        </div>
        <span className="game-chip"><Ico name="people" size={11} /> {g.entries}</span>
      </div>
      <div className="raffle-perforation" aria-hidden />
      <div className="text-sm font-black text-amber-300">
        {headline(g, t('coins'))} · {t('raffleWinnersCount', { n: g.max_winners })}
      </div>
      {locked ? (
        <Chrono to={g.starts_at!} />
      ) : (
        <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
          <GameCountdown g={g} />
        </div>
      )}
      <ol className="mt-3 grid grid-cols-3 gap-1.5 text-[11px] font-bold">
        {steps.map((s, i) => (
          <li key={i} className={cx('raffle-step', s.ok && 'raffle-step-ok')}>
            <Ico name={s.ok ? 'check' : 'hourglass'} size={11} /> {s.label}
          </li>
        ))}
      </ol>
      <div className="mt-3">
        {g.drawn ? (
          <span className={cx('text-sm font-black', g.won ? 'text-amber-300' : 'opacity-80')}>{g.won ? <><Ico name="trophy" /> {t('youWon')}: {g.prize}</> : t('raffleNotWon')}</span>
        ) : g.played ? (
          <span className="text-sm font-black text-amber-300"><Ico name="ticket" /> {t('raffleYouAreIn')}</span>
        ) : !g.eligible ? (
          <span className="text-xs opacity-80"><Ico name="lock" size={11} /> {g.require_phone ? t('gameNeedsPhoneOrService') : t('gameNotEligible')}</span>
        ) : started ? (
          <Button
            onClick={async () => {
              try {
                await play(g.id);
                toast(t('raffleYouAreIn'));
                onEntered();
                return true;
              } catch (e) {
                toast(errText(e), 'err');
                return null;
              }
            }}
          >
            <Ico name="ticket" /> {t('raffleEnter')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The play area, shown inside the game's own card (stays in the page – no popup). */
function GameStage({ play: playFn, game, onClose }: { play: PlayFn; game: PublicGame; onClose: () => void }) {
  const { t, errText, toast } = usePrefs();
  const [result, setResult] = useState<PlayResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [answers, setAnswers] = useState<number[][]>(() => (game.questions ?? []).map(() => []));

  async function play(extra: Record<string, unknown> = {}) {
    if (busy || result) return null;
    setBusy(true);
    try {
      const r = await playFn(game.id, { answers, ...extra });
      setResult(r);
      return true;
    } catch (e) {
      toast(errText(e), 'err');
      return null;
    } finally {
      setBusy(false);
    }
  }

  // scratch: the result exists before the customer scratches (it is hidden under the silver layer)
  useEffect(() => {
    if (game.kind === 'scratch') void play();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const showOutcome = revealed || (game.kind === 'quiz' && !!result);
  const outcome = result && (
    <div className={cx('anim-pop relative overflow-visible rounded-3xl p-4 text-center', result.won ? 'flame-card' : 'game-outcome-lose')}>
      {result.won ? (
        <>
          <div className="confetti" aria-hidden />
          <Icon3D name="trophy" tone="amber" size="lg" />
          <div className="mt-2 text-xl font-black">{t('youWon')}</div>
          <div className="mt-1 text-lg font-black text-brand-600 dark:text-brand-400">{result.reward?.label}</div>
          <p className="mt-1 text-xs text-zinc-500">{result.saved ? t('prizeSavedHint') : t('wonHint')}</p>
        </>
      ) : (
        <>
          <div className="text-lg font-black">{result.qualified ? t('betterLuck') : t('quizWrong')}</div>
          <p className="mt-1 text-xs text-zinc-500">{t('winnersLeft', { n: result.winnersLeft })}</p>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="game-kind">{t('playing')}</span>
        <button onClick={onClose} disabled={busy} className="game-close" aria-label={t('close')}>
          <Ico name="x" size={14} />
        </button>
      </div>
      <div className="space-y-4">
        {game.kind === 'wheel' && <Wheel3D segments={game.prizes ?? []} result={result} busy={busy} onSpin={() => play()} onDone={() => setRevealed(true)} />}
        {game.kind === 'giftbox' && <GiftBoxes count={game.prizes?.length ?? 0} result={result} busy={busy} onPick={(i) => play({ pick: i })} onDone={() => setRevealed(true)} />}
        {game.kind === 'scratch' && <Scratch result={result} onDone={() => setRevealed(true)} />}
        {game.kind === 'quiz' && !result && (
          <div className="space-y-3">
            {(game.questions ?? []).map((q, i) => (
              <div key={i} className="quiz-card rounded-2xl p-3">
                <div className="mb-2 font-black">
                  {i + 1}. {q.q}
                  {q.multi && <span className="ms-1 text-xs font-bold text-amber-200/70">({t('pickAllCorrect')})</span>}
                </div>
                <div className="grid gap-1.5">
                  {q.options.map((o, j) => {
                    const on = answers[i]?.includes(j);
                    return (
                      <button
                        key={j}
                        onClick={() =>
                          setAnswers((a) => a.map((x, k) => (k !== i ? x : q.multi ? (on ? x.filter((y) => y !== j) : [...x, j]) : [j])))
                        }
                        className={cx('btn3d flex items-center gap-2 rounded-xl px-3 py-2.5 text-start text-sm font-bold', on ? 'btn3d-primary' : 'btn3d-soft')}
                      >
                        <span className={cx('flex h-5 w-5 shrink-0 items-center justify-center border-2', q.multi ? 'rounded-md' : 'rounded-full', on ? 'border-current' : 'border-zinc-400')}>
                          {on && <Ico name="check" size={11} />}
                        </span>
                        {o}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <button className="game-play-btn w-full justify-center" disabled={answers.some((a) => a.length === 0)} onClick={() => play()}>
              <Ico name="check" /> {t('sendAnswers')}
            </button>
          </div>
        )}
        {showOutcome && outcome}
        {busy && !result && game.kind !== 'wheel' && game.kind !== 'giftbox' && <p className="text-center text-sm text-amber-100/70">{t('processing')}</p>}
        {showOutcome && (
          <button className="game-play-btn w-full justify-center" onClick={onClose}>
            {t('close')}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---- 3D wheel: real segments from the game; spins and stops on the drawn segment */
const WHEEL_GOLD = ['#d4a537', '#e3bd52', '#a87f1f', '#f0d27a'];
const WHEEL_BLACK = ['#1c1917', '#292524', '#0c0a09', '#3a3330'];
function Wheel3D({ segments, result, busy, onSpin, onDone }: { segments: { label: string; win: boolean }[]; result: PlayResult | null; busy: boolean; onSpin: () => void; onDone: () => void }) {
  const { t } = usePrefs();
  const n = Math.max(3, segments.length);
  const segs = segments.length >= 3 ? segments : [...segments, ...Array.from({ length: 3 - segments.length }, () => ({ label: '', win: false }))];
  const [angle, setAngle] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const seg = 360 / n;
  useEffect(() => {
    if (!result) return;
    const idx = result.segment >= 0 ? result.segment : segs.findIndex((s) => !s.win);
    const target = idx >= 0 ? idx : 0;
    // pointer at the top: rotate so the middle of the target segment ends under it (± a little inside the segment)
    const jitter = (Math.random() - 0.5) * seg * 0.6;
    const stop = 360 * 7 + (360 - (target * seg + seg / 2)) + jitter;
    setSpinning(true);
    const id = requestAnimationFrame(() => setAngle(stop));
    const done = setTimeout(() => {
      setSpinning(false);
      onDone();
    }, 5200);
    return () => (cancelAnimationFrame(id), clearTimeout(done));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  const label = (s: { label: string; win: boolean }) => (s.win ? s.label : s.label || t('tryAgain'));
  return (
    <div className="wheel-stage">
      <div className="wheel-pointer" aria-hidden />
      <div className="wheel-tilt">
        <div
          className="wheel-rim"
          role="button"
          tabIndex={busy || result ? -1 : 0}
          aria-label={t('spin')}
          aria-disabled={busy || !!result}
          onClick={() => !busy && !result && onSpin()}
          onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && !busy && !result && (e.preventDefault(), onSpin())}
        >
          {Array.from({ length: 16 }).map((_, i) => (
            <span key={i} className="wheel-bulb" style={{ transform: `rotate(${i * 22.5}deg) translateY(calc(-8.5rem + 7px))`, animationDelay: `${(i % 2) * 0.35}s` }} />
          ))}
          <svg viewBox="-100 -100 200 200" className="wheel-disc" style={{ transform: `rotate(${angle}deg)`, transition: spinning ? 'transform 5s cubic-bezier(.12,.67,.1,1)' : 'none' }}>
            <defs>
              <radialGradient id="wshine" cx="50%" cy="35%" r="70%">
                <stop offset="0%" stopColor="#fff" stopOpacity=".35" />
                <stop offset="60%" stopColor="#fff" stopOpacity="0" />
              </radialGradient>
            </defs>
            {segs.map((s, i) => {
              const a0 = (i * seg - 90) * (Math.PI / 180);
              const a1 = ((i + 1) * seg - 90) * (Math.PI / 180);
              const mid = ((i + 0.5) * seg - 90) * (Math.PI / 180);
              const big = seg > 180 ? 1 : 0;
              const text = label(s);
              return (
                <g key={i}>
                  <path
                    d={`M0 0 L${96 * Math.cos(a0)} ${96 * Math.sin(a0)} A96 96 0 ${big} 1 ${96 * Math.cos(a1)} ${96 * Math.sin(a1)} Z`}
                    fill={s.win ? WHEEL_GOLD[i % WHEEL_GOLD.length] : WHEEL_BLACK[i % WHEEL_BLACK.length]}
                    stroke="#f5e2a8"
                    strokeWidth="1.2"
                  />
                  <text
                    x={60 * Math.cos(mid)}
                    y={60 * Math.sin(mid)}
                    transform={`rotate(${(i + 0.5) * seg + ((i + 0.5) * seg > 90 && (i + 0.5) * seg < 270 ? 180 : 0)} ${60 * Math.cos(mid)} ${60 * Math.sin(mid)})`}
                    fill={s.win ? '#1c1917' : '#f5e2a8'}
                    fontSize={n > 6 ? 8.5 : 10.5}
                    fontWeight="900"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    style={{ paintOrder: 'stroke', stroke: s.win ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.5)', strokeWidth: 1.5 }}
                  >
                    {text.length > 12 ? text.slice(0, 11) + '…' : text}
                  </text>
                </g>
              );
            })}
            <circle r="96" fill="url(#wshine)" pointerEvents="none" />
          </svg>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation(); // the rim also spins → only once
              if (!busy && !result) onSpin();
            }}
            disabled={busy || !!result}
            className="wheel-hub"
            aria-label={t('spin')}
          >
            {busy && !result ? '…' : t('spin')}
          </button>
        </div>
      </div>
      {!result && <p className="mt-3 text-center text-sm font-bold text-zinc-500">{t('spinHint')}</p>}
    </div>
  );
}

/* ---- gift boxes: N 3D boxes, pick one, it opens */
function GiftBoxes({ count, result, busy, onPick, onDone }: { count: number; result: PlayResult | null; busy: boolean; onPick: (i: number) => void; onDone: () => void }) {
  const { t } = usePrefs();
  const [picked, setPicked] = useState<number | null>(null);
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    if (!result || picked === null) return;
    const a = setTimeout(() => setOpened(true), 350);
    const b = setTimeout(onDone, 1500);
    return () => (clearTimeout(a), clearTimeout(b));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  const n = Math.max(2, count);
  return (
    <div>
      <div className={cx('grid justify-items-center gap-4', n <= 3 ? 'grid-cols-3' : n === 4 ? 'grid-cols-2' : 'grid-cols-3')}>
        {Array.from({ length: n }).map((_, i) => {
          const content = result?.boxes?.[i];
          const isPicked = picked === i;
          return (
            <button
              key={i}
              disabled={busy || picked !== null}
              onClick={() => {
                setPicked(i);
                onPick(i);
              }}
              className={cx('gift3d', isPicked && 'gift3d-picked', isPicked && !result && 'gift-shake', opened && 'gift3d-open', opened && !isPicked && 'opacity-60')}
              data-tone={i % 2 ? 'black' : 'gold'}
              aria-label={`${t('box')} ${i + 1}`}
            >
              <span className="gift3d-lid" />
              <span className="gift3d-body" />
              <span className="gift3d-ribbon" />
              {opened && (
                <span className={cx('gift3d-content anim-pop', content?.win ? 'text-amber-300' : 'text-zinc-300')}>
                  {content?.win ? content.label : t('emptyBox')}
                </span>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-4 text-center text-sm font-bold text-zinc-500">{picked === null ? t('pickABox') : !opened ? t('processing') : ''}</p>
    </div>
  );
}

/* ---- scratch card: rub the silver layer to reveal the single drawn outcome */
function Scratch({ result, onDone }: { result: PlayResult | null; onDone: () => void }) {
  const { t } = usePrefs();
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(false);
  const drawing = useRef(false);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, c.width, c.height);
    g.addColorStop(0, '#9ca3af');
    g.addColorStop(0.35, '#f4f4f5');
    g.addColorStop(0.65, '#a1a1aa');
    g.addColorStop(1, '#e4e4e7');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = 'rgba(63,63,70,.75)';
    ctx.font = '900 22px sans-serif';
    ctx.textAlign = 'center';
    for (let y = 26; y < c.height; y += 34) for (let x = 24; x < c.width; x += 52) ctx.fillText('★', x, y);
  }, []);
  const scratch = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !result) return;
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    const ctx = c.getContext('2d')!;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(((e.clientX - r.left) / r.width) * c.width, ((e.clientY - r.top) / r.height) * c.height, 24, 0, Math.PI * 2);
    ctx.fill();
    if (!done.current) {
      const px = ctx.getImageData(0, 0, c.width, c.height).data;
      let clear = 0;
      for (let i = 3; i < px.length; i += 64) if (px[i] === 0) clear++;
      if (clear / (px.length / 64) > 0.5) {
        done.current = true;
        c.style.transition = 'opacity .45s';
        c.style.opacity = '0';
        onDone();
      }
    }
  };
  return (
    <div className="scratch-frame mx-auto w-72 rounded-3xl p-3">
      <div className="relative h-40 overflow-hidden rounded-2xl">
        <div className={cx('absolute inset-0 flex flex-col items-center justify-center gap-1 text-2xl font-black', result?.won ? 'bg-gradient-to-br from-amber-200 via-amber-400 to-amber-600 text-zinc-900' : 'bg-zinc-900 text-amber-100/70')}>
          {result && (result.won ? <><Ico name="trophy" size={28} /> {result.reward?.label}</> : t('tryAgain'))}
        </div>
        <canvas
          ref={ref}
          width={288}
          height={160}
          className="absolute inset-0 h-full w-full cursor-pointer touch-none"
          onPointerDown={(e) => ((drawing.current = true), scratch(e))}
          onPointerMove={scratch}
          onPointerUp={() => (drawing.current = false)}
          onPointerLeave={() => (drawing.current = false)}
        />
      </div>
      <p className="mt-2 text-center text-sm font-bold text-amber-200">{result ? t('scratchHint') : t('processing')}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- coins + store + feedback */
export function LoyaltyPanel({ code, info, onChange }: { code: string; info: LoyaltyInfo; onChange: () => void }) {
  const { t, toast, errText } = usePrefs();
  const [redeem, setRedeem] = useState<StoreProduct | null>(null);
  const [qr, setQr] = useState<{ code: string; product: string; free: boolean; discount: number } | null>(null);
  const coins = info.coins ?? 0;

  return (
    <>
      {info.canFeedback && !info.feedbackDone && <FeedbackCard code={code} points={info.points !== false} onDone={onChange} />}
      {!!info.visitCoins && info.visitCoins > 0 && (
        <Card className="anim-pop reward-card text-center font-black">
          <Ico name="coin" /> {t('visitCoinsEarned', { n: info.visitCoins })}
        </Card>
      )}
      {/* review sent: a clean thank-you – the customer is never told about the price check */}
      {info.feedbackDone && (
        <Card className="anim-pop text-center font-black text-emerald-700 dark:text-emerald-300">
          <Ico name="check" /> {t('reviewThanks')}
          {info.coinsAwarded != null && info.coinsAwarded > 0 && (
            <span className="ms-2 text-brand-600 dark:text-brand-400">
              <Ico name="coin" /> +{info.coinsAwarded}
            </span>
          )}
        </Card>
      )}

      {info.hasPhone && info.coins !== null && (
        <Card className="anim-in space-y-3">
          <div className="flex items-center gap-3">
            <Icon3D name="coin" tone="amber" />
            <div className="flex-1">
              <div className="text-xs font-bold text-zinc-500">{t('myCoins')}</div>
              <div className="num text-2xl font-black text-brand-600 dark:text-brand-400">{coins}</div>
            </div>
          </div>
          {info.products.length > 0 && (
            <>
              <h3 className="flex items-center gap-2 font-extrabold">
                <Ico name="bag" /> {t('pointsStore')}
              </h3>
              <ul className="grid gap-2 sm:grid-cols-2">
                {info.products.map((p) => {
                  const pct = Math.min(100, Math.round((coins / p.points_price) * 100));
                  return (
                    <li key={p.id} className="rounded-2xl border border-zinc-200 p-3 dark:border-zinc-800">
                      <div className="flex items-center gap-2">
                        <span className="flex-1 font-black">{p.name}</span>
                        <span className="num text-sm text-zinc-500 line-through">{money(p.price_dh)}</span>
                      </div>
                      {p.description && <p className="text-xs text-zinc-500">{p.description}</p>}
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                        <div className="h-full rounded-full bg-gradient-to-l from-amber-400 to-amber-600 transition-all duration-700" style={{ width: `${pct}%` }} />
                      </div>
                      <div className="mt-1 flex items-center justify-between text-xs">
                        <span className="num font-bold">
                          {Math.min(coins, p.points_price)} / {p.points_price} {t('coins')}
                        </span>
                        <Button size="sm" variant={coins >= p.points_price ? 'primary' : 'soft'} disabled={coins <= 0} onClick={() => setRedeem(p)}>
                          {coins >= p.points_price ? t('getFree') : t('useCoins')}
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </Card>
      )}

      {redeem && (
        <RedeemModal
          ticketCode={code}
          product={redeem}
          coins={coins}
          onClose={() => setRedeem(null)}
          onDone={(r) => {
            setRedeem(null);
            toast(t('redeemDone'));
            if (r.code) setQr({ code: r.code, product: r.product, free: r.free, discount: r.discount });
            onChange();
          }}
        />
      )}
      {qr && <RedemptionQrModal r={qr} onClose={() => setQr(null)} />}
    </>
  );
}

function FeedbackCard({ code, points, onDone }: { code: string; points: boolean; onDone: () => void }) {
  const { t, toast, errText } = usePrefs();
  const [rating, setRating] = useState<number | null>(null);
  const [paid, setPaid] = useState('');
  const [text, setText] = useState('');
  return (
    <Card className="anim-in space-y-3 border-2 border-brand-500/50">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <Icon3D name="stars" tone="amber" size="sm" /> {t('feedbackTitle')}
      </h2>
      <p className="text-sm text-zinc-500">{t(points ? 'feedbackHint' : 'feedbackHintPlain')}</p>
      {/* 3 clear faces: not satisfied / so-so / satisfied */}
      <div className="text-sm font-bold">{t('satisfactionAsk')}</div>
      <SatisfactionPicker value={rating} onChange={setRating} />
      <Field label={t('howMuchPaid')}>
        <Input type="number" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} dir="ltr" placeholder="DH" />
      </Field>
      <Field label={`${t('comment')} (${t('optional')})`}>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} />
      </Field>
      <Button
        className="w-full"
        disabled={!paid || !rating}
        onClick={async () => {
          try {
            const r = await apiPost<{ coins: number; match: boolean }>(`/api/public/tickets/${code}`, { action: 'feedback', rating, paid: Number(paid), feedback: text });
            toast(t('reviewThanks'), 'ok');
            void r;
            onDone();
            return true;
          } catch (e) {
            toast(errText(e), 'err');
            return null;
          }
        }}
      >
        <Ico name="check" /> {t('send')}
      </Button>
    </Card>
  );
}

/* -------------------------------------------------------------------------- salon: play without a turn */
const PHONE_KEY = 'alami-client-phone';

/**
 * Salon page games: play before taking a turn. The customer gives a phone number once
 * (kept on this device) – a prize won now is saved on that number and comes automatically
 * with the next ticket.
 */
export function SalonGames({ slug, games: initial, deviceId }: { slug: string; games: PublicGame[]; deviceId: string }) {
  const { t, toast, errText } = usePrefs();
  const [phone, setPhone] = useState('');
  const [draft, setDraft] = useState('');
  const [state, setState] = useState<{ games: PublicGame[]; saved: { label: string; game: string }[] } | null>(null);
  const [ask, setAsk] = useState(false);

  useEffect(() => {
    try {
      setPhone(localStorage.getItem(PHONE_KEY) || '');
    } catch {}
  }, []);
  const load = useCallback(
    (ph: string) =>
      apiPost<{ games: PublicGame[]; saved: { label: string; game: string }[] }>('/api/public/games', { action: 'state', slug, phone: ph, deviceId })
        .then(setState)
        .catch(() => null),
    [slug, deviceId],
  );
  useEffect(() => {
    void load(phone);
  }, [phone, load]);

  const games = (state?.games ?? initial).map(normalizeGame).filter((g) => !(g.kind === 'raffle' && g.drawn && !g.played));
  if (!games.length && !state?.saved.length) return null;

  const play: PlayFn = (gameId, extra = {}) => apiPost<PlayResult>('/api/public/games', { action: 'play', slug, phone, deviceId, gameId, ...extra });

  return (
    <section className="anim-in space-y-2">
      <h2 className="flex items-center gap-2 text-lg font-extrabold">
        <span className="game-icon game-icon-sm"><Ico name="trophy" size={16} /></span> {t('gamesTitle')}
      </h2>
      {/* prizes waiting for the next visit */}
      {state?.saved.map((r, i) => (
        <div key={i} className="flame-card rounded-2xl p-3 text-sm font-black">
          <Ico name="trophy" /> {t('prizeSaved')}: {r.label} <span className="text-xs font-bold text-zinc-500">· {r.game}</span>
          <div className="mt-0.5 text-xs font-bold text-zinc-500">{t('prizeSavedHint')}</div>
        </div>
      ))}
      {!phone ? (
        <div className="game-card space-y-2 rounded-3xl p-4">
          <p className="text-sm font-bold">{t('playNeedsPhone')}</p>
          {ask ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const v = draft.trim();
                if (v.replace(/\D/g, '').length < 9) return toast(t('errBadPhone'), 'err');
                try {
                  localStorage.setItem(PHONE_KEY, v);
                } catch {}
                setPhone(v);
              }}
              className="flex gap-2"
            >
              <input value={draft} onChange={(e) => setDraft(e.target.value)} inputMode="tel" dir="ltr" placeholder="06…" className="input !bg-white/90 !text-zinc-900" maxLength={20} />
              <button type="submit" className="btn3d btn3d-primary rounded-xl px-4 text-sm font-black">
                <Ico name="check" />
              </button>
            </form>
          ) : (
            <button onClick={() => setAsk(true)} className="btn3d btn3d-primary inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-black">
              <Ico name="play" /> {t('playNow')}
            </button>
          )}
        </div>
      ) : (
        <GamesList
          games={games}
          header={false}
          play={async (id, extra) => {
            try {
              return await play(id, extra);
            } catch (e) {
              toast(errText(e), 'err');
              throw e;
            }
          }}
          onPlayed={() => void load(phone)}
        />
      )}
    </section>
  );
}
