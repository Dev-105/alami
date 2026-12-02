import { createHmac } from 'crypto';
import { alamiConfig } from '@/config/alami.config';
import { db } from './supabase';
import { HttpError } from './http';
import { businessDate } from '@/lib/time';

/**
 * Daily anti-abuse for customers (withdraw / switch barber / take a new turn loops).
 * When a device goes over the limits it is blocked for the rest of the day, together
 * with its network (same Wi-Fi = same public IP). Only an HMAC of the IP is stored.
 * Never throws for infrastructure reasons: if migration 005 is missing it is a no-op.
 */

type Action = 'take' | 'cancel' | 'switch';

export function clientNet(req: Request): string | null {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = fwd || req.headers.get('x-real-ip') || null;
  if (!ip) return null;
  const secret = process.env.SESSION_SECRET || 'alami';
  return createHmac('sha256', secret).update(`net:${ip}`).digest('hex').slice(0, 32);
}

/** Throws 429 DAILY_LIMIT if this device or its network is blocked today. */
export async function assertNotBlocked(deviceId: string | null, net: string | null) {
  const keys: string[] = [];
  if (deviceId) keys.push(`and(scope.eq.device,key.eq.${deviceId})`);
  if (net && alamiConfig.antiAbuse.blockNetwork) keys.push(`and(scope.eq.network,key.eq.${net})`);
  if (!keys.length) return;
  const { data, error } = await db().from('client_blocks').select('id').eq('day', businessDate()).or(keys.join(',')).limit(1);
  if (!error && data?.length) throw new HttpError(429, 'DAILY_LIMIT');
}

async function block(scope: 'device' | 'network', key: string, reason: string) {
  await db().from('client_blocks').upsert({ day: businessDate(), scope, key, reason }, { onConflict: 'day,scope,key', ignoreDuplicates: true });
}

/** Log an action; if the limits are now exceeded, block the device + its network for today. */
export async function recordAction(action: Action, deviceId: string | null, net: string | null, ticketId?: string) {
  try {
    const day = businessDate();
    const ins = await db().from('client_action_log').insert({ day, action, device_id: deviceId, net_hash: net, ticket_id: ticketId ?? null });
    if (ins.error) return; // migration 005 not run
    const { maxWithdrawalsPerDay, maxCombinedPerDay, maxNetworkCombinedPerDay, blockNetwork } = alamiConfig.antiAbuse;

    if (deviceId) {
      const { data } = await db().from('client_action_log').select('action').eq('day', day).eq('device_id', deviceId);
      const rows = (data ?? []) as { action: Action }[];
      const withdrawals = rows.filter((r) => r.action === 'cancel').length;
      if (withdrawals > maxWithdrawalsPerDay || rows.length > maxCombinedPerDay) {
        const reason = `withdrawals=${withdrawals} combined=${rows.length}`;
        await block('device', deviceId, reason);
        if (net && blockNetwork) await block('network', net, `device ${reason}`);
      }
    }
    // device id reset (cleared storage / other phone) on the same Wi-Fi → network-wide limit
    if (net && blockNetwork) {
      const { count } = await db().from('client_action_log').select('id', { count: 'exact', head: true }).eq('day', day).eq('net_hash', net).neq('action', 'take');
      if ((count ?? 0) > maxNetworkCombinedPerDay) await block('network', net, `network withdrawals/switches=${count}`);
    }
  } catch (e) {
    console.error('[abuse] record failed', e);
  }
}
