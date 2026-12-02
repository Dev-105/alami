import { randomInt } from 'crypto';
import { db, must } from './supabase';
import { HttpError } from './http';
import { applyCoins } from './loyalty';
import { messages, notify } from './push';
import type { Game, GamePrize, GameReward, QueueTicket } from '@/lib/types';

/**
 * Games (الألعاب) – the outcome is always decided on the server:
 *  - wheel   : 3+ segments (prizes + "try again"); lands on the drawn segment
 *  - scratch : one random prize (or nothing) under the silver layer
 *  - giftbox : N boxes; the customer picks one and opens it
 *  - quiz    : every answer right → enters the draw
 *  - raffle  : players enter; at the end time random entries win (raffle_draw)
 * Win chance + the winner cap (game_play / raffle_draw lock the game row) always apply.
 */

export interface PublicGame {
  id: string;
  kind: Game['kind'];
  title: string;
  description: string | null;
  starts_at: string | null;
  ends_at: string | null;
  show_countdown: boolean;
  reward_type: Game['reward_type'];
  reward_value: number;
  reward_label: string | null;
  require_phone: boolean;
  max_winners: number;
  winners_left: number;
  /** wheel segments / boxes count / scratch prizes – labels only */
  prizes: { label: string; win: boolean }[];
  /** quiz: questions without the answers; multi = several correct answers to tick */
  questions: { q: string; options: string[]; multi: boolean }[];
  drawn: boolean;
  entries: number;
  /** for a ticket */
  eligible?: boolean;
  played?: boolean;
  won?: boolean;
  prize?: string | null;
}

const isWin = (p: GamePrize) => p.type !== 'none';

export function rewardText(g: Pick<Game, 'reward_type' | 'reward_value' | 'reward_label'>): string {
  if (g.reward_label) return g.reward_label;
  if (g.reward_type === 'percent') return `-${g.reward_value}%`;
  if (g.reward_type === 'coins') return `+${g.reward_value} coins`;
  return g.reward_type;
}

function prizeText(p: GamePrize): string {
  if (p.label) return p.label;
  if (p.type === 'percent') return `-${p.value}%`;
  if (p.type === 'coins') return `+${p.value} coins`;
  return p.type;
}

/** The game's outcomes; single-prize games (raffle / quiz / older games) use the reward fields. */
function outcomes(g: Game): GamePrize[] {
  const list = (g.prizes ?? []).filter((p) => p && (p.label || p.type !== 'none'));
  if (list.length) return list;
  return [{ label: rewardText(g), type: g.reward_type, value: Number(g.reward_value) }];
}

const snapshot = (g: Game, p: GamePrize): GameReward => ({ gameId: g.id, game: g.title, kind: g.kind, type: p.type === 'none' ? 'item' : p.type, value: Number(p.value) || 0, label: prizeText(p) });

/** Raffles whose end time passed are drawn on the next read (once, atomically). */
async function drawDueRaffles(games: Game[]) {
  const due = games.filter((g) => g.kind === 'raffle' && !g.drawn_at && g.ends_at && Date.parse(g.ends_at) <= Date.now());
  for (const g of due) {
    const reward = snapshot(g, outcomes(g)[0]);
    const r = await db().rpc('raffle_draw', { p_game: g.id, p_reward: reward });
    if (r.error) continue; // migration 010 not run
    const winners = (r.data ?? []) as { id: string; ticket_id: string | null; customer_id: string | null }[];
    g.drawn_at = new Date().toISOString();
    for (const w of winners) {
      if (reward.type === 'coins' && w.customer_id && reward.value > 0) await applyCoins(w.customer_id, reward.value, 'game', w.ticket_id, w.id).catch(() => null);
      if (w.ticket_id) {
        const t = (await db().from('queue_tickets').select('barber_id,client_name,queue_number').eq('id', w.ticket_id).maybeSingle()).data as
          | { barber_id: string; client_name: string; queue_number: number }
          | null;
        if (t) await notify({ barberId: t.barber_id }, messages.gameWinner(t.client_name, t.queue_number, reward.label), `win:${w.id}`);
      }
    }
  }
}

/** Active / upcoming games of a salon (+ recently drawn raffles), optional per-ticket state. */
/** Who is playing: a ticket (active turn) or just a customer (phone) without a turn. */
export interface Player {
  ticket?: QueueTicket | null;
  customer?: { id: string; phone: string; name?: string | null } | null;
  deviceId?: string | null;
}

export async function gamesFor(branchId: string, ticket?: QueueTicket, player?: Player): Promise<PublicGame[]> {
  const r = await db().from('games').select('*').eq('is_active', true).or(`branch_id.is.null,branch_id.eq.${branchId}`);
  if (r.error) return []; // migration 009 not run
  const all = r.data as Game[];
  await drawDueRaffles(all);
  const now = Date.now();
  // finished games disappear, except a drawn raffle stays visible 24 h to show the result
  const games = all.filter((g) => !g.ends_at || Date.parse(g.ends_at) > now || (g.kind === 'raffle' && Date.parse(g.ends_at) > now - 86_400_000));
  if (!games.length) return [];
  const plays = await db().from('game_plays').select('game_id,won,ticket_id,customer_id,device_id,reward').in('game_id', games.map((g) => g.id));
  const rows = (plays.data ?? []) as { game_id: string; won: boolean; ticket_id: string | null; customer_id: string | null; device_id: string | null; reward: GameReward | null }[];
  const custId = ticket?.customer_id ?? player?.customer?.id ?? null;
  const dev = player?.deviceId ?? null;
  const who = ticket || player;
  return games.map((g) => {
    const winners = rows.filter((p) => p.game_id === g.id && p.won).length;
    const mine = who
      ? rows.find(
          (p) =>
            p.game_id === g.id &&
            ((ticket && p.ticket_id === ticket.id) || (custId && p.customer_id === custId) || (!ticket && dev && !p.ticket_id && p.device_id === dev)),
        )
      : undefined;
    return {
      id: g.id,
      kind: g.kind,
      title: g.title,
      description: g.description,
      starts_at: g.starts_at,
      ends_at: g.ends_at,
      show_countdown: g.show_countdown,
      reward_type: g.reward_type,
      reward_value: Number(g.reward_value),
      reward_label: g.reward_label,
      require_phone: g.require_phone,
      max_winners: g.max_winners,
      winners_left: Math.max(0, g.max_winners - winners),
      prizes: outcomes(g).map((p) => ({ label: prizeText(p), win: isWin(p) })),
      questions: (g.questions ?? []).map((q) => ({ q: q.q, options: q.options, multi: Array.isArray(q.answer) && q.answer.length > 1 })),
      drawn: !!g.drawn_at,
      entries: rows.filter((p) => p.game_id === g.id).length,
      ...(who
        ? { eligible: ticket && ['waiting', 'called', 'in_service', 'requested'].includes(ticket.status) ? eligibleFor(g, ticket) : canPlayWithoutTurn(g, custId || player?.customer?.phone || ticket?.client_phone || null), played: !!mine, won: !!mine?.won, prize: mine?.reward?.label ?? null }
        : {}),
    };
  });
}

/** Without a turn: anyone can play; a phone is needed when the game requires it (to keep the prize). */
function canPlayWithoutTurn(g: Game, customerId: string | null): boolean {
  return !g.require_phone || !!customerId;
}

function eligibleFor(g: Game, t: QueueTicket): boolean {
  if (!['waiting', 'called', 'in_service', 'requested'].includes(t.status)) return false;
  if (g.require_phone && !t.client_phone) return false;
  if (!g.eligible_service_ids?.length) return true;
  return t.service_ids.some((id) => g.eligible_service_ids.includes(id));
}

const sameSet = (a: number[], b: number[]) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

/**
 * Play with an active ticket (prize goes on that ticket) – or with no turn at all
 * (`player.customer` by phone): the prize is then saved on the customer and comes with
 * their next ticket (customer_rewards, migration 012).
 */
export async function playGame(input: QueueTicket | (Player & { branchId: string }), gameId: string, body: { answers?: unknown; pick?: unknown }) {
  const asTicket = 'ticket_code' in input ? (input as QueueTicket) : null;
  const pl = asTicket ? null : (input as Player & { branchId: string });
  // a ticket that is no longer active plays like a customer without a turn
  const activeTicket = asTicket && ['waiting', 'called', 'in_service', 'requested'].includes(asTicket.status) ? asTicket : null;
  const branchId = asTicket ? asTicket.branch_id : pl!.branchId;
  const customerId = asTicket?.customer_id ?? pl?.customer?.id ?? null;
  const phone = asTicket?.client_phone ?? pl?.customer?.phone ?? null;
  const device = asTicket ? ((asTicket as QueueTicket & { device_id?: string | null }).device_id ?? null) : (pl?.deviceId ?? null);

  const g = must(await db().from('games').select('*').eq('id', gameId).maybeSingle()) as Game | null;
  if (!g || !g.is_active || (g.branch_id && g.branch_id !== branchId)) throw new HttpError(404, 'NOT_FOUND');
  if (g.require_phone && !phone) throw new HttpError(400, 'PHONE_REQUIRED');
  if (activeTicket ? !eligibleFor(g, activeTicket) : !canPlayWithoutTurn(g, customerId)) throw new HttpError(400, 'GAME_NOT_ELIGIBLE');
  const list = outcomes(g);
  const prizes = list.filter(isWin);

  // quiz: every question answered exactly right (all correct options ticked, nothing else)
  let qualified = true;
  if (g.kind === 'quiz') {
    const given = Array.isArray(body.answers) ? body.answers : [];
    qualified = (g.questions ?? []).every((q, i) => {
      const want = (Array.isArray(q.answer) ? q.answer : [q.answer]).map(Number);
      const got = (Array.isArray(given[i]) ? given[i] : [given[i]]).map(Number).filter((x: number) => Number.isFinite(x));
      return sameSet(want, got);
    });
  }

  // raffle: this is an entry; winners are drawn at the end time
  const raffle = g.kind === 'raffle';
  if (raffle && !g.ends_at) throw new HttpError(400, 'GAME_CLOSED');

  const chance = Math.round(Number(g.win_chance) * 100);
  const win = !raffle && qualified && prizes.length > 0 && randomInt(10_000) < chance;
  const prize = win ? prizes[randomInt(prizes.length)] : null;
  const reward = prize ? snapshot(g, prize) : null;

  const res = await db().rpc('game_play', {
    p_game: g.id,
    p_ticket: activeTicket?.id ?? null,
    p_customer: customerId,
    p_phone: phone,
    p_device: device,
    p_win: win,
    p_reward: reward ?? {},
  });
  if (res.error) {
    const code = ['ALREADY_PLAYED', 'GAME_CLOSED', 'GAME_NOT_STARTED'].find((c) => res.error!.message.includes(c));
    throw new HttpError(400, code ?? 'SERVER_ERROR', res.error.message);
  }
  const play = res.data as { id: string; won: boolean; winners_left: number };
  const won = play.won && !!reward; // the cap may have turned a win into a loss
  if (won && reward) {
    if (reward.type === 'coins' && customerId && reward.value > 0) await applyCoins(customerId, reward.value, 'game', activeTicket?.id ?? null, play.id);
    if (activeTicket) await notify({ barberId: activeTicket.barber_id }, messages.gameWinner(activeTicket.client_name, activeTicket.queue_number, reward.label), `win:${play.id}`);
  }

  // where the animation must land
  const blanks = list.map((p, i) => (isWin(p) ? -1 : i)).filter((i) => i >= 0);
  const prizeIndex = won && prize ? list.indexOf(prize) : -1;
  let segment = prizeIndex;
  if (!won) segment = blanks.length ? blanks[randomInt(blanks.length)] : -1;

  // gift boxes: the picked box holds the result; the others show what else was inside
  let boxes: { label: string; win: boolean }[] | undefined;
  if (g.kind === 'giftbox') {
    const n = list.length;
    const pick = Math.min(n - 1, Math.max(0, Math.round(Number(body.pick)) || 0));
    const inside = won && prize ? prize : list.find((p) => !isWin(p)) ?? { label: '', type: 'none', value: 0 };
    const rest = [...list];
    const at = rest.indexOf(inside as GamePrize);
    if (at >= 0) rest.splice(at, 1);
    else rest.pop();
    for (let i = rest.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    boxes = [];
    for (let i = 0, k = 0; i < n; i++) {
      const p = i === pick ? (inside as GamePrize) : rest[k++] ?? { label: '', type: 'none', value: 0 };
      boxes.push({ label: isWin(p) ? prizeText(p) : '', win: i === pick ? won : isWin(p) });
    }
  }

  // won without a turn → the prize waits on the customer for the next visit (coins are credited now)
  const saved = won && !activeTicket && !!customerId && reward?.type !== 'coins';
  return { won, qualified, entered: raffle, saved, reward: won ? reward : null, winnersLeft: play.winners_left, segment, boxes };
}
