import { handler, ok } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';

export const dynamic = 'force-dynamic';

export const GET = handler(async () => {
  const branches = must(
    await db().from('branches').select('id,name,slug,address,open_time,close_time').eq('is_active', true).order('name'),
  );
  return ok({ branches });
});
