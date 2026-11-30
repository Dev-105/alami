import { handler, HttpError, ok } from '@/lib/server/http';
import { bookingOpen, computeSlots, getBarber, getBranch, loadBarberDay, tomorrow } from '@/lib/server/data';

export const dynamic = 'force-dynamic';

/** Approximate next-day slots for one barber. */
export const GET = handler(async (req: Request) => {
  const barberId = new URL(req.url).searchParams.get('barberId');
  if (!barberId) throw new HttpError(400, 'BAD_REQUEST');
  const barber = await getBarber(barberId);
  const branch = await getBranch(barber.branch_id);
  if (!bookingOpen(branch)) return ok({ open: false, slots: [] });
  const day = await loadBarberDay(barber, branch, tomorrow());
  return ok({ open: true, date: day.date, slots: computeSlots(day, branch), blocks: day.blocks });
});
