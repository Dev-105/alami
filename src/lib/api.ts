'use client';
import { enqueue } from './offline';

export class ApiError extends Error {
  constructor(public code: string, public status: number, message?: string) {
    super(message || code);
  }
}

async function handle<T>(res: Response): Promise<T> {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* empty */
  }
  if (!res.ok) {
    const b = (body || {}) as { error?: string; message?: string };
    throw new ApiError(b.error || 'ERROR', res.status, b.message);
  }
  return body as T;
}

export async function apiGet<T>(url: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', headers: { Accept: 'application/json' } });
  } catch {
    throw new ApiError('OFFLINE', 0);
  }
  return handle<T>(res);
}

export async function apiPost<T>(url: string, body: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError('OFFLINE', 0);
  }
  return handle<T>(res);
}

/**
 * POST that survives offline: if the network is down the action is stored in the
 * outbox and replayed automatically when the connection returns.
 */
export async function apiPostQueued<T>(url: string, body: unknown): Promise<{ queued: true } | T> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    enqueue(url, body);
    return { queued: true };
  }
  try {
    return await apiPost<T>(url, body);
  } catch (e) {
    if (e instanceof ApiError && e.code === 'OFFLINE') {
      enqueue(url, body);
      return { queued: true };
    }
    throw e;
  }
}

export function isQueued(r: unknown): r is { queued: true } {
  return !!r && typeof r === 'object' && (r as { queued?: boolean }).queued === true;
}
