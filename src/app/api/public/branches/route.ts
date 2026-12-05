import { handler, ok } from '@/lib/server/http';
import { db, must } from '@/lib/server/supabase';

export const dynamic = 'force-dynamic';

export const GET = handler(async () => {
  const [br, bb] = await Promise.all([
    db().from('branches').select('id,name,slug,address,open_time,close_time').eq('is_active', true).order('name'),
    // barber names under each salon (public: names + chair only)
    db().from('barbers').select('id,branch_id,display_name,chair_number').eq('is_active', true).eq('is_frozen', false).order('chair_number'),
  ]);
  const barbers = (bb.error ? [] : bb.data ?? []) as { id: string; branch_id: string; display_name: string; chair_number: number }[];
  const branches = (must(br) as { id: string }[]).map((b) => ({
    ...b,
    barbers: barbers.filter((x) => x.branch_id === b.id).map(({ id, display_name, chair_number }) => ({ id, display_name, chair_number })),
  }));
  return ok({ branches });
});
