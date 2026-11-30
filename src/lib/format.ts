import { alamiConfig } from '@/config/alami.config';

export function money(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  const s = Math.abs(v).toLocaleString('fr-MA', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  return `${v < 0 ? '-' : ''}${s} ${alamiConfig.currency}`;
}

export function num(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

export function sum<T>(arr: T[], f: (x: T) => number): number {
  return Math.round(arr.reduce((a, x) => a + num(f(x)), 0) * 100) / 100;
}

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}
