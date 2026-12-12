import { timingSafeEqual } from 'crypto';
import { handler, HttpError, ok } from '@/lib/server/http';
import { sweep } from '@/lib/server/autoflow';

export const dynamic = 'force-dynamic';

/**
 * One tick per minute from a scheduler (see supabase/cron_tick.sql), so alerts and forgotten
 * turns are handled even while nobody has the app open. Needs CRON_SECRET (off without it).
 */
export const GET = handler(async (req: Request) => {
  const secret = process.env.CRON_SECRET;
  const given = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  if (!secret || given.length !== want.length || !timingSafeEqual(given, want)) throw new HttpError(404, 'NOT_FOUND');
  await sweep(true);
  return ok({ ok: true });
});
