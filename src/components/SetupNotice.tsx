'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '@/lib/api';
import type { I18nKey } from '@/config/i18n';
import { usePrefs } from './Providers';
import { Ico, Icon3D } from './Icon';

interface Health {
  status: string;
  checks: { supabaseUrl: boolean; serverKey: string; adminPassword: boolean; sessionSecret: boolean; database: string };
}

const msg: Record<string, I18nKey> = {
  SETUP_MISSING: 'setupMissing',
  SETUP_WRONG_KEY: 'setupWrongKey',
  SETUP_DB_PERMISSION: 'setupDbPermission',
  SETUP_SCHEMA_MISSING: 'setupSchemaMissing',
  SETUP_MIGRATION_NEEDED: 'setupMigration',
};

/** Shows exactly what is wrong with the Supabase / env setup (no secrets displayed). */
export function SetupNotice() {
  const { t } = usePrefs();
  const [h, setH] = useState<Health | null>(null);
  useEffect(() => {
    apiGet<Health>('/api/health').then(setH).catch(() => {});
  }, []);
  if (!h || h.status === 'ok') return null;
  const c = h.checks;
  const row = (ok: boolean, label: string, detail?: string) => (
    <li className="flex items-center gap-2">
      <Ico name={ok ? 'check' : 'x'} className={ok ? 'text-emerald-500' : 'text-red-500'} />
      <span className="font-mono text-xs" dir="ltr">
        {label}
      </span>
      {detail && <span className="text-xs text-zinc-500" dir="ltr">({detail})</span>}
    </li>
  );
  return (
    <div className="mb-4 rounded-3xl border-2 border-amber-500/60 bg-amber-50 p-5 dark:bg-amber-500/10">
      <div className="flex items-center gap-3">
        <Icon3D name="warning" tone="amber" />
        <div className="text-lg font-black">{t('setupTitle')}</div>
      </div>
      <p className="mt-3 font-semibold">{t(msg[h.status] ?? 'setupMissing')}</p>
      <ul className="mt-3 space-y-1">
        {row(c.supabaseUrl, 'NEXT_PUBLIC_SUPABASE_URL')}
        {row(c.serverKey === 'secret' || c.serverKey === 'service_role', 'SUPABASE_SECRET_KEY', c.serverKey)}
        {row(c.adminPassword, 'ADMIN_PASSWORD')}
        {row(c.sessionSecret, 'SESSION_SECRET')}
        {row(c.database === 'ok', 'database', c.database === 'ok' ? 'ok' : c.database.slice(0, 80))}
      </ul>
      <p className="mt-3 text-xs text-zinc-500">{t('setupRestart')}</p>
    </div>
  );
}
