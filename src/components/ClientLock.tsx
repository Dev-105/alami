'use client';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { getActiveTicket, setTicketActive } from '@/lib/myTickets';
import { loadSnapshot, removeSnapshot } from '@/lib/offline';

export const BARBER_TOKEN_KEY = 'alami-barber-token';

const CLIENT_AREA = (p: string) => p === '/' || p.startsWith('/salon') || p.startsWith('/ticket');
const ACTIVE = ['waiting', 'called', 'in_service'];

/**
 * Entry gate (first load of the site):
 *  - client area: verify with the server whether this device's ticket is still really
 *    active. Active → go to it. Expired / finished → release the lock so the client can
 *    book again (never redirected back into an expired ticket).
 *  - installed app on a barber phone (`/`) → barber space.
 * While this runs a shimmer skeleton is shown instead of the page, so nothing can be
 * clicked before the destination is known. Later in-app navigations use the quick local check.
 */
export function EntryGate({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [ready, setReady] = useState(false);
  const target = useRef<string | null>(null);
  const started = useRef(false);

  // First load: full verification
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const path = window.location.pathname;
    const go = (to: string) => {
      if (to === path) return setReady(true);
      target.current = to;
      router.replace(to);
    };

    (async () => {
      if (!CLIENT_AREA(path)) return setReady(true);
      const active = getActiveTicket();
      if (active) {
        try {
          const res = await fetch(`/api/public/tickets/${active.code}/status`, { cache: 'no-store' });
          const r = (await res.json()) as { status: string | null; active: boolean };
          if (res.ok && r.active) {
            // keep a fresh view if the cached ticket state is outdated
            const snap = loadSnapshot<{ ticket?: { status?: string } }>(`ticket-${active.code}`);
            if (snap?.data?.ticket?.status && snap.data.ticket.status !== r.status) removeSnapshot(`ticket-${active.code}`);
            return go(`/ticket/${active.code}`);
          }
          // expired (grace over), cancelled, done or unknown → unlock this device
          setTicketActive(active.code, false);
          removeSnapshot(`ticket-${active.code}`);
          return setReady(true);
        } catch {
          // offline: trust the local lock
          return go(`/ticket/${active.code}`);
        }
      }
      if (path === '/') {
        const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone;
        if (standalone && localStorage.getItem(BARBER_TOKEN_KEY)) return go('/barber');
      }
      setReady(true);
    })();
  }, [router]);

  // Redirect finished → reveal
  useEffect(() => {
    if (!ready && target.current && pathname === target.current) {
      target.current = null;
      setReady(true);
    }
  }, [pathname, ready]);

  // Later navigations (already verified): quick local lock for client pages
  useEffect(() => {
    if (!ready) return;
    if (pathname !== '/' && !pathname.startsWith('/salon')) return;
    const active = getActiveTicket();
    if (active) router.replace(`/ticket/${active.code}`);
  }, [pathname, ready, router]);

  return ready ? <>{children}</> : <EntrySkeleton />;
}

/** Subtle shimmering placeholder blocks shaped like the app shell. */
export function EntrySkeleton() {
  return (
    <div aria-busy="true" aria-live="polite" className="min-h-dvh">
      <span className="sr-only">…</span>
      <div className="border-b border-zinc-200 dark:border-zinc-800">
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-3">
          <div className="shimmer h-8 w-8 rounded-lg" />
          <div className="shimmer h-4 w-24 rounded-md" />
          <div className="shimmer ms-auto h-9 w-9 rounded-xl" />
        </div>
      </div>
      <div className="mx-auto max-w-3xl space-y-4 px-4 py-6">
        <div className="shimmer h-32 rounded-3xl" />
        <div className="shimmer h-5 w-40 rounded-md" />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="shimmer h-24 rounded-2xl" />
          <div className="shimmer h-24 rounded-2xl" />
        </div>
        <div className="shimmer h-16 rounded-2xl" />
      </div>
    </div>
  );
}

/** @deprecated kept for imports; the gate now does this. */
export function ClientLock() {
  return null;
}
