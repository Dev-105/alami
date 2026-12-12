import { handler, HttpError, ok, str } from '@/lib/server/http';
import { db } from '@/lib/server/supabase';
import { getFeatures } from '@/lib/server/features';
import type { StoreProduct } from '@/lib/types';

export const dynamic = 'force-dynamic';

/**
 * Customer wallet (no login): identified by a ticket code this device took before
 * (kept in localStorage). Returns coins, the salon's store and the customer's redemptions
 * (with their QR codes). Nothing about other customers is ever returned.
 */
export const GET = handler(async (req: Request) => {
  const code = str(new URL(req.url).searchParams.get('ticket'), 20).toUpperCase();
  if (!/^[A-Z0-9]{6,12}$/.test(code)) throw new HttpError(400, 'BAD_REQUEST');
  // points switched off by the owner: no balance, no store (nothing is deleted)
  if (!(await getFeatures()).points) return ok({ ready: false, off: true, hasPhone: false, coins: null, products: [], redemptions: [] });
  const t = await db().from('queue_tickets').select('id,branch_id,customer_id').eq('ticket_code', code).maybeSingle();
  if (t.error || !t.data) throw new HttpError(404, 'NOT_FOUND');
  const ticket = t.data as { id: string; branch_id: string; customer_id: string | null };
  if (!ticket.customer_id) return ok({ ready: true, hasPhone: false, coins: null, products: [], redemptions: [] });

  const [c, p, r] = await Promise.all([
    db().from('customers').select('coins,name').eq('id', ticket.customer_id).maybeSingle(),
    db().from('store_products').select('*').eq('is_active', true).or(`branch_id.is.null,branch_id.eq.${ticket.branch_id}`).order('sort_order'),
    db()
      .from('store_redemptions')
      .select('*, product:store_products(name,price_dh)')
      .eq('customer_id', ticket.customer_id)
      .order('created_at', { ascending: false })
      .limit(20),
  ]);
  if (c.error) return ok({ ready: false, hasPhone: true, coins: null, products: [], redemptions: [] }); // migration 009 not run
  return ok({
    ready: true,
    hasPhone: true,
    coins: (c.data as { coins: number } | null)?.coins ?? 0,
    name: (c.data as { name: string | null } | null)?.name ?? null,
    products: p.error ? [] : (p.data as StoreProduct[]),
    redemptions: r.error
      ? []
      : (r.data as { id: string; code: string | null; status: string; points_used: number; discount_dh: number; free: boolean; created_at: string; product: { name: string; price_dh: number } | null }[]).map((x) => ({
          code: x.code,
          status: x.status,
          points: x.points_used,
          discount: Number(x.discount_dh),
          free: x.free,
          created_at: x.created_at,
          product: x.product?.name ?? '—',
        })),
  });
});
