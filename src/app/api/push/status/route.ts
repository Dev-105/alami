import { handler, ok, str } from '@/lib/server/http';
import { db } from '@/lib/server/supabase';
import { pushConfigured } from '@/lib/server/push';

export const dynamic = 'force-dynamic';

/** Diagnostics: which roles this browser endpoint is registered for on the server. */
export const GET = handler(async (req: Request) => {
  const endpoint = str(new URL(req.url).searchParams.get('endpoint'), 1000);
  if (!/^https:\/\//.test(endpoint)) return ok({ configured: pushConfigured(), roles: [] });
  const { data } = await db().from('push_subscriptions').select('role').eq('endpoint', endpoint);
  return ok({ configured: pushConfigured(), roles: ((data ?? []) as { role: string }[]).map((r) => r.role) });
});
