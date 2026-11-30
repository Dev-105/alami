import { handler, ok } from '@/lib/server/http';
import { db } from '@/lib/server/supabase';
import { expireGrace } from '@/lib/server/data';

export const dynamic = 'force-dynamic';

/**
 * Lightweight entry check used by the app shell on first load:
 * is this device's ticket still genuinely active? (expired calls are cleared first)
 */
export const GET = handler(async (_req: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  await expireGrace(true);
  const { data } = await db().from('queue_tickets').select('status').eq('ticket_code', code.toUpperCase()).maybeSingle();
  const status = (data as { status: string } | null)?.status ?? null;
  return ok({ status, active: status === 'waiting' || status === 'called' || status === 'in_service' });
});
