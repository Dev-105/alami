'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { Button, Card, Field, Input, Select, Spinner } from '@/components/ui';
import { apiGet, apiPost } from '@/lib/api';
import { clearSnapshots } from '@/lib/offline';
import { touch } from '@/lib/deviceLock';
import { markStaffDevice } from '@/lib/staffAccess';
import { Icon3D } from '@/components/Icon';

interface Opt {
  id: string;
  display_name: string;
  chair_number: number;
  branch: { name: string } | null;
}

export default function BarberLogin() {
  const { t, errText, toast } = usePrefs();
  const router = useRouter();
  const [list, setList] = useState<Opt[] | null>(null);
  const [barberId, setBarberId] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ barbers: Opt[] }>('/api/barber/login')
      .then((r) => {
        setList(r.barbers);
        const last = localStorage.getItem('alami-last-barber');
        if (last && r.barbers.some((b) => b.id === last)) setBarberId(last);
      })
      .catch((e) => {
        setList([]);
        toast(errText(e), 'err');
      });
  }, [errText, toast]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return; // Enter pressed twice
    setBusy(true);
    try {
      await apiPost('/api/barber/login', { barberId, pin });
      localStorage.setItem('alami-last-barber', barberId);
      clearSnapshots(); // never show another barber's cached data
      touch('barber'); // fresh login = verified now (no lock loop after the PIN fallback)
      markStaffDevice('barber'); // home screen keeps a way back to the barber space
      router.replace('/barber');
    } catch (err) {
      toast(errText(err), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <TopBar title={t('barberSpace')} />
      <main className="mx-auto max-w-sm px-4 py-10">
        <Card>
          <div className="mb-3 flex justify-center"><Icon3D name="scissors" size="xl" /></div>
          <h1 className="mb-4 text-center text-2xl font-black">{t('barberLogin')}</h1>
          {!list ? (
            <Spinner />
          ) : (
            <form onSubmit={submit} className="space-y-4">
              <Field label={t('selectYourName')}>
                <Select value={barberId} onChange={(e) => setBarberId(e.target.value)} required>
                  <option value="">—</option>
                  {list.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.display_name} · {b.branch?.name} · #{b.chair_number}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={t('pin')}>
                <Input
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="text-center text-2xl tracking-[0.5em]"
                  dir="ltr"
                  required
                />
              </Field>
              <Button className="w-full" size="lg" loading={busy} disabled={!barberId || !pin}>
                {t('login')}
              </Button>
            </form>
          )}
        </Card>
      </main>
    </>
  );
}
