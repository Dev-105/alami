'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { Button, Card, Field, Input } from '@/components/ui';
import { apiPost } from '@/lib/api';
import { clearSnapshots } from '@/lib/offline';
import { touch } from '@/lib/deviceLock';
import { markStaffDevice } from '@/lib/staffAccess';
import { Icon3D } from '@/components/Icon';

function LoginForm() {
  const { t, errText, toast } = usePrefs();
  const router = useRouter();
  const sp = useSearchParams();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return; // Enter pressed twice
    setBusy(true);
    try {
      await apiPost('/api/admin/login', { password });
      clearSnapshots();
      touch('owner'); // fresh login = verified now
      markStaffDevice('owner'); // home screen keeps a way back to the owner space
      const next = sp.get('next');
      router.replace(next && (next.startsWith('/admin') || /^\/r\/[A-Z0-9]+$/.test(next)) ? next : '/admin');
    } catch (err) {
      toast(errText(err), 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <Field label={t('password')}>
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required dir="ltr" />
      </Field>
      <Button className="w-full" size="lg" loading={busy} disabled={!password}>
        {t('login')}
      </Button>
    </form>
  );
}

export default function AdminLogin() {
  const { t } = usePrefs();
  return (
    <>
      <TopBar title={t('ownerSpace')} />
      <main className="mx-auto max-w-sm px-4 py-10">
        <Card>
          <div className="mb-3 flex justify-center"><Icon3D name="owner" tone="violet" size="xl" /></div>
          <h1 className="mb-4 text-center text-2xl font-black">{t('ownerLogin')}</h1>
          <Suspense>
            <LoginForm />
          </Suspense>
        </Card>
      </main>
    </>
  );
}
