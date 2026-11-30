import { getBarber, getBranch, loadBarberDay, today } from './data';
import { messages, notify, ticketUrl } from './push';

/**
 * After any queue change of a barber: tell the called client "it's your turn" and the
 * client right behind "you're next". Event keys make each alert fire once only.
 */
export async function notifyQueueProgress(barberId: string) {
  try {
    const barber = await getBarber(barberId);
    const day = await loadBarberDay(barber, await getBranch(barber.branch_id), today());
    const line = day.est.ordered
      .map((id) => day.tickets.find((t) => t.id === id)!)
      .filter((t) => t && (t.status === 'called' || t.status === 'waiting'));
    const [first, second] = line;
    const jobs: Promise<void>[] = [];
    if (first?.status === 'called') {
      jobs.push(
        notify({ ticketId: first.id }, { ...messages.called(first.queue_number, barber.display_name), url: ticketUrl(first.ticket_code) }, `called:${first.id}:${first.called_at}`),
      );
      if (second) jobs.push(notify({ ticketId: second.id }, { ...messages.next(second.queue_number, barber.display_name), url: ticketUrl(second.ticket_code) }, `next:${second.id}`));
    } else if (first) {
      jobs.push(notify({ ticketId: first.id }, { ...messages.next(first.queue_number, barber.display_name), url: ticketUrl(first.ticket_code) }, `next:${first.id}`));
    }
    await Promise.allSettled(jobs);
  } catch (e) {
    console.error('[push] queue progress', e);
  }
}
