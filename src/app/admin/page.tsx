'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { TopBar } from '@/components/TopBar';
import { usePrefs } from '@/components/Providers';
import { NetworkBanner } from '@/components/NetworkBanner';
import { RefreshButton } from '@/components/RefreshButton';
import { BottomNav, useHashTab, type NavItem } from '@/components/BottomNav';
import { Card, Spinner } from '@/components/ui';
import { useLiveData } from '@/lib/hooks';
import { alamiConfig } from '@/config/alami.config';
import { apiPost, ApiError } from '@/lib/api';
import { clearSnapshots, removeSnapshotsWithPrefix } from '@/lib/offline';
import { restoreScroll } from '@/lib/walletNav';
import type { AdminData } from '@/components/admin/shared';
import { Overview, OWNER_REFRESH_EVENT } from '@/components/admin/Overview';
import { BranchesPanel, BarbersPanel } from '@/components/admin/Staff';
import { CatalogPanel } from '@/components/admin/Catalog';
import { ExpensesPanel, LogsPanel } from '@/components/admin/Finance';
import { ReportsPanel } from '@/components/admin/Reports';
import { Icon3D } from '@/components/Icon';
import { NotifyPrompt } from '@/components/Notifications';
import { PendingExports } from '@/components/admin/PendingExports';
import { WorkModeButton } from '@/components/admin/WorkMode';
import { DeviceLockGate } from '@/components/DeviceLock';
import { useStaffSounds } from '@/lib/sounds';
import { markStaffDevice } from '@/lib/staffAccess';
import type { PushRole } from '@/lib/push';

const OWNER_PUSH: PushRole = { role: 'owner' };
const TAB_IDS = ['overview', 'barbers', 'branches', 'catalog', 'expenses', 'logs', 'reports'] as const;
type Tab = (typeof TAB_IDS)[number];

export default function AdminDashboard() {
  const router = useRouter();
  const { t, errText, toast } = usePrefs();
  const live = useLiveData<AdminData>('/api/admin/data', {
    snapshotKey: 'admin-data',
    cooldownSec: alamiConfig.timing.ownerLockSeconds,
    manualOnly: true, // no background / automatic fetching: owner taps refresh after the 20 s lock
  });
  useEffect(() => {
    if (live.data) markStaffDevice('owner'); // signed in on this device → home keeps a way back
  }, [live.data]);
  const inflight = useRef(new Set<string>());
  useStaffSounds(); // owner = staff: preload + cache transaction sounds
  const [tab, setTab] = useHashTab<Tab>(TAB_IDS, 'overview');
  const nav: NavItem<Tab>[] = [
    { id: 'overview', icon: 'chart', tone: 'amber', label: t('overview') },
    { id: 'barbers', icon: 'scissors', tone: 'sky', label: t('barbers') },
    { id: 'branches', icon: 'home', tone: 'green', label: t('branches') },
    { id: 'catalog', icon: 'gift', tone: 'violet', label: t('catalog') },
    { id: 'expenses', icon: 'cart', tone: 'red', label: t('expenses') },
    { id: 'logs', icon: 'logs', tone: 'blue', label: t('logs') },
    { id: 'reports', icon: 'folder', tone: 'zinc', label: t('reports') },
  ];
  const current = nav.find((x) => x.id === tab) ?? nav[0];

  // Coming back from a barber wallet → same tab (hash) and same scroll position.
  const hasData = !!live.data;
  useEffect(() => {
    if (hasData) restoreScroll();
  }, [hasData, tab]);

  useEffect(() => {
    if (live.error?.code === 'UNAUTHORIZED') router.replace('/admin/login');
  }, [live.error, router]);

  async function act(body: Record<string, unknown>, okMsg?: string) {
    // Same owner action already running → ignore duplicate (double click, two buttons).
    const key = JSON.stringify(body);
    if (inflight.current.has(key)) throw new Error('DUPLICATE');
    inflight.current.add(key);
    try {
      const r = await apiPost('/api/admin/action', body);
      toast(okMsg || t('done'));
      await live.reload();
      return r;
    } catch (e) {
      toast(errText(e), 'err');
      if (e instanceof ApiError && e.code === 'UNAUTHORIZED') router.replace('/admin/login');
      throw e;
    } finally {
      inflight.current.delete(key);
    }
  }

  async function logout() {
    await apiPost('/api/admin/login', { logout: true }).catch(() => {});
    clearSnapshots();
    router.replace('/admin/login');
  }

  const d = live.data;
  return (
    <>
      <DeviceLockGate scope="owner" onFallback={logout} />
      <TopBar title={t('dashboard')} onLogout={logout} push={OWNER_PUSH} lockScope="owner">
        {/* Owner ↔ barber work view (remembers which barber the owner is) */}
        <WorkModeButton data={live.data ?? null} />
      </TopBar>
      <main className="mx-auto max-w-5xl space-y-4 px-4 pb-28 pt-4">
        <NetworkBanner variant="staff" offline={live.offline} fromCache={live.fromCache} onRetry={live.refresh} cooldownLeft={live.cooldownLeft} />
        {/* Reminder at the very top: past days whose Excel report was never downloaded */}
        {live.data && <PendingExports data={live.data} />}
        <NotifyPrompt target={OWNER_PUSH} />
        {/* Section title (navigation lives in the bottom bar) */}
        <div className="flex items-center gap-3">
          <Icon3D name={current.icon} tone={current.tone} />
          <h1 className="flex-1 text-xl font-black">{current.label}</h1>
          <RefreshButton
            since={live.fetchedAt}
            onClick={() => {
              // full refresh: every cached owner view (other salons / periods / days) is dropped,
              // so switching salon or section afterwards always shows up-to-date data
              removeSnapshotsWithPrefix('admin-report:');
              removeSnapshotsWithPrefix('admin-ops:');
              window.dispatchEvent(new Event(OWNER_REFRESH_EVENT)); // stats panel refreshes with the same tap
              return live.refresh();
            }}
            left={live.cooldownLeft}
            small
          />
        </div>

        {!d && (live.error && live.error.code !== 'UNAUTHORIZED' ? <Card className="text-red-600">{errText(live.error)}</Card> : <Spinner />)}
        {d && tab === 'overview' && <Overview data={d} />}
        {d && tab === 'barbers' && <BarbersPanel data={d} act={act} />}
        {d && tab === 'branches' && <BranchesPanel data={d} act={act} />}
        {d && tab === 'catalog' && <CatalogPanel data={d} act={act} />}
        {d && tab === 'expenses' && <ExpensesPanel data={d} act={act} />}
        {d && tab === 'logs' && <LogsPanel data={d} />}
        {d && tab === 'reports' && <ReportsPanel data={d} act={act} />}
      </main>
      <BottomNav items={nav} value={tab} onChange={setTab} />
    </>
  );
}
