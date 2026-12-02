import { handler, HttpError, ok, requireBarberCtx, str } from '@/lib/server/http';
import { getSession } from '@/lib/server/session';
import { confirmRedemption, findRedemption, maskPhone } from '@/lib/server/redemptions';

export const dynamic = 'force-dynamic';

/** Scanned redemption QR: details for the barber / owner (phone masked). */
export const GET = handler(async (_req: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  const r = await findRedemption({ code: str(code, 20) });
  if (!r) throw new HttpError(404, 'NOT_FOUND');
  const s = await getSession();
  return ok({
    code: r.code,
    status: r.status,
    points: r.points_used,
    discount: Number(r.discount_dh),
    free: r.free,
    product: r.product ? { name: r.product.name, price: Number(r.product.price_dh) } : null,
    customer: { phone: maskPhone(r.customer?.phone), name: r.customer?.name ?? null },
    created_at: r.created_at,
    done_at: r.done_at,
    confirmed_by: r.confirmed_by,
    canConfirm: !!s && (s.role === 'barber' || s.role === 'admin'),
  });
});

/** Barber or owner confirms the hand-over → status done + loyalty expense booked. */
export const POST = handler(async (req: Request, ctx: { params: Promise<{ code: string }> }) => {
  const { code } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const s = await getSession();
  if (!s) throw new HttpError(401, 'UNAUTHORIZED');
  if (s.role === 'admin' && !s.actAs) {
    const r = await confirmRedemption({ code: str(code, 20) }, { kind: 'owner' }, str(body.branchId, 64) || null);
    return ok({ ok: true, amount: r.amount });
  }
  const { id, byOwner } = await requireBarberCtx();
  const r = await confirmRedemption({ code: str(code, 20) }, { kind: 'barber', id, byOwner });
  return ok({ ok: true, amount: r.amount });
});
