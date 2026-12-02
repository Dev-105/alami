import { handler, ok } from '@/lib/server/http';
import {
  barberVisibleOn,
  bookingOpen,
  getBranchBarbers,
  getBranchBySlug,
  getBranchCatalog,
  loadBarberDays,
  today,
  tomorrow,
  toPublicDay,
} from '@/lib/server/data';
import { dayBounds, offerActiveAt, offerValidOn, isDayOff } from '@/lib/schedule';
import { minutesOfDay } from '@/lib/time';
import { gamesFor } from '@/lib/server/games';

export const dynamic = 'force-dynamic';

export const GET = handler(async (_req: Request, ctx: { params: Promise<{ slug: string }> }) => {
  const { slug } = await ctx.params;
  const branch = await getBranchBySlug(slug);
  const [barbers, catalog] = await Promise.all([getBranchBarbers(branch.id), getBranchCatalog(branch.id)]);
  const date = today();
  const days = await loadBarberDays(branch, barbers, date);
  const nowMin = minutesOfDay();
  const tmr = tomorrow();

  const games = await gamesFor(branch.id);
  const offers = catalog.offers
    .filter((o) => o.show_to_clients && offerValidOn(o, date))
    .map((o) => ({ ...o, activeNow: offerActiveAt(o, date, nowMin) }));

  return ok({
    serverNow: Date.now(),
    branch: {
      id: branch.id,
      name: branch.name,
      slug: branch.slug,
      address: branch.address,
      location_url: branch.location_url,
      phone: branch.phone,
      open_time: branch.open_time,
      close_time: branch.close_time,
      next_day_booking_enabled: branch.next_day_booking_enabled,
    },
    services: catalog.services,
    offers,
    // Barbers on a day off / frozen / not present are hidden from clients
    barbers: days.filter((d) => !d.dayOff && !d.barber.is_frozen && d.barber.is_present_today).map(toPublicDay),
    bookingOpen: bookingOpen(branch),
    tomorrowBarbers: days
      .filter((d) => barberVisibleOn({ ...d, dayOff: isDayOff(d.daysOff, tmr) }, true))
      .map((d) => ({ id: d.barber.id, display_name: d.barber.display_name, chair_number: d.barber.chair_number })),
    // After hours / full: every working barber can receive a request ("طلب") to approve
    requestBarbers: days
      .filter((d) => !d.barber.is_frozen && !isDayOff(d.daysOff, tmr))
      .map((d) => ({ id: d.barber.id, display_name: d.barber.display_name, chair_number: d.barber.chair_number })),
    // Shop open right now? (outside: customers send a request instead of taking a number)
    openNow: ((b) => Date.now() >= b.openAt && Date.now() < b.closeAt)(dayBounds(branch, date)),
    games,
  });
});
