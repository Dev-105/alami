'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { Card, Spinner } from '@/components/ui';
import { Icon3D } from '@/components/Icon';
import { BARBER_TOKEN_KEY } from '@/components/ClientLock';
import { apiPost } from '@/lib/api';
import { clearSnapshots } from '@/lib/offline';
import { markStaffDevice } from '@/lib/staffAccess';
import { touch } from '@/lib/deviceLock';

/**
 * Barber quick-login QR landing (/b/<token>): logs in without a PIN, remembers the
 * token on this device so an installed app / reopened browser logs in again by itself.
 */
export default function QrLogin() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const { t } = usePrefs();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    apiPost('/api/barber/qr-login', { token })
      .then(() => {
        localStorage.setItem(BARBER_TOKEN_KEY, token);
        clearSnapshots(); // fresh data for the barber who just logged in
        touch('barber');
        markStaffDevice('barber');
        router.replace('/barber');
      })
      .catch(() => {
        localStorage.removeItem(BARBER_TOKEN_KEY);
        setFailed(true);
      });
  }, [token, router]);

  return (
    <>
      <TopBar title={t('barberSpace')} />
      <main className="mx-auto max-w-sm px-4 py-12">
        <Card className="flex flex-col items-center gap-4 text-center">
          <Icon3D name={failed ? 'warning' : 'key'} tone={failed ? 'red' : 'amber'} size="xl" />
          {failed ? (
            <>
              <p className="font-bold">{t('qrInvalid')}</p>
              <Link href="/barber/login" className="font-bold text-brand-600 underline dark:text-brand-400">
                {t('barberLogin')}
              </Link>
            </>
          ) : (
            <>
              <p className="font-bold">{t('qrLoggingIn')}</p>
              <Spinner />
            </>
          )}
        </Card>
      </main>
    </>
  );
}
