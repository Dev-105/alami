import type { GameReward } from './types';

/**
 * What a won prize means at the chair, in DH (shared by the barber card, the completion
 * form and the server so the numbers always match):
 *  - collect : what the barber takes from the customer
 *  - worth   : the value given away → booked as a "loyalty" expense (paid by the owner)
 *  - addBack : added back to the recorded service price, so the service counts at full
 *              price (barber commission unchanged) while the gift sits in expenses
 * Coins prizes were credited when won → nothing to do at the chair.
 */
export interface PrizeMath {
  collect: number;
  worth: number;
  addBack: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function prizeMath(prize: GameReward | null | undefined, expected: number): PrizeMath | null {
  if (!prize) return null;
  const price = Math.max(0, Number(expected) || 0);
  const value = Math.max(0, Number(prize.value) || 0);
  switch (prize.type) {
    case 'percent': {
      const off = r2((price * Math.min(100, value)) / 100);
      return { collect: r2(price - off), worth: off, addBack: off };
    }
    case 'service': {
      // free service: its set value (or the whole ticket when no value was set), never more than the ticket
      const off = r2(Math.min(value > 0 ? value : price, price));
      return { collect: r2(price - off), worth: off, addBack: off };
    }
    case 'item':
      // free item handed over: customer pays the service as usual; the item's value is the gift
      return { collect: price, worth: r2(value), addBack: 0 };
    default:
      return { collect: price, worth: 0, addBack: 0 };
  }
}
