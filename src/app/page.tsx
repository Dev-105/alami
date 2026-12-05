'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { Card, Spinner } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { getVisibleTickets, type MyTicket } from '@/lib/myTickets';
import { alamiConfig } from '@/config/alami.config';
import { Ico, Icon3D } from '@/components/Icon';
import { SetupNotice } from '@/components/SetupNotice';

interface BranchLite {
  id: string;
  name: string;
  slug: string;
  address: string | null;
  open_time: string;
  close_time: string;
  barbers?: { id: string; display_name: string; chair_number: number }[];
}

export default function Home() {
  const { t, lang } = usePrefs();
  // manual only (no background polling): the list rarely changes
  const live = useLiveData<{ branches: BranchLite[] }>('/api/public/branches', { snapshotKey: 'branches', manualOnly: true });
  const [mine, setMine] = useState<MyTicket[]>([]);
  useEffect(() => setMine(getVisibleTickets()), []);

  return (
    <>
      <TopBar />
      <main className="mx-auto max-w-3xl px-4 py-6">
        <NetworkBanner variant="client" offline={live.offline && !live.data} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />

        <section className="mb-6 rounded-3xl bg-gradient-to-br from-zinc-900 to-zinc-800 p-6 text-white shadow-lg dark:from-zinc-900 dark:to-black">
          <div className="text-sm font-bold text-brand-400">{alamiConfig.brand.name}</div>
          <h1 className="mt-2 flex items-center gap-3 text-3xl font-black"><Icon3D name="scissors" size="lg" />{alamiConfig.brand.nameAr}</h1>
          <p className="mt-2 text-zinc-300">{alamiConfig.brand.tagline[lang]}</p>
        </section>

        {mine.length > 0 && (
          <section className="mb-6">
            <h2 className="mb-2 text-lg font-extrabold">{t('myTickets')}</h2>
            <div className="flex flex-wrap gap-2">
              {mine.map((m) => (
                <Link key={m.code} href={`/ticket/${m.code}`} className="chip bg-brand-500 px-3 py-1.5 text-sm text-zinc-950">
                  <Ico name="ticket" /> {m.code}
                </Link>
              ))}
            </div>
          </section>
        )}

        <h2 className="mb-3 text-lg font-extrabold">{t('chooseSalon')}</h2>
        {live.loading && !live.data && <Spinner />}
        <SetupNotice />
        {live.error && !live.error.code.startsWith('SETUP') && <Card className="text-red-600">{t('error')}</Card>}
        <div className="grid gap-3 sm:grid-cols-2">
          {live.data?.branches.map((b) => (
            <Link key={b.id} href={`/salon/${b.slug}`} className="card block transition hover:border-brand-500">
              <div className="flex items-center gap-3 text-xl font-black"><Icon3D name="shop" />{b.name}</div>
              {b.address && <div className="mt-1 text-sm text-zinc-500"><Ico name="location" /> {b.address}</div>}
              {/* who works here: an overview before choosing the salon, then the barber */}
              {!!b.barbers?.length && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {b.barbers.map((x) => (
                    <span key={x.id} className="home-barber-chip">
                      <Ico name="barber" size={12} /> {x.display_name}
                    </span>
                  ))}
                </div>
              )}
              <div className="num mt-2 text-end text-sm font-semibold text-zinc-500">
                {b.open_time.slice(0, 5)} → {b.close_time.slice(0, 5)}
              </div>
            </Link>
          ))}
          {live.data && !live.data.branches.length && <p className="text-zinc-500">{t('noSalons')}</p>}
        </div>

        {/* no barber / owner buttons here: staff open /barber or /admin directly (their own QR / link) */}
      </main>
    </>
  );
}
