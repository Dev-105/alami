import { handler, HttpError, ok, str } from '@/lib/server/http';
import { sendTest } from '@/lib/server/push';

export const dynamic = 'force-dynamic';

/**
 * Send a test notification to THIS browser (its endpoint must already be registered).
 * Returns the push service answer so delivery problems can be told apart:
 * server/keys vs. subscription vs. browser/OS display.
 */
export const POST = handler(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  const endpoint = str(body.endpoint, 1000);
  if (!/^https:\/\//.test(endpoint)) throw new HttpError(400, 'BAD_REQUEST');
  const r = await sendTest(endpoint, body.lang === 'ar' ? 'ar' : 'darja');
  return ok(r);
});
