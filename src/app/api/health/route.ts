import { NextResponse } from 'next/server';
import { db, keyKind, serverKey, SetupError, must } from '@/lib/server/supabase';

export const dynamic = 'force-dynamic';

/** Setup diagnostics (no secrets returned): env vars, key type, DB reachability, schema. */
export async function GET() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const kind = keyKind(serverKey());
  const checks = {
    supabaseUrl: !!url,
    serverKey: kind,
    adminPassword: !!process.env.ADMIN_PASSWORD,
    sessionSecret: (process.env.SESSION_SECRET || '').length >= 16,
    database: 'unchecked' as string,
  };
  let status = 'ok';
  try {
    must(await db().from('branches').select('id').limit(1));
    checks.database = 'ok';
    // migration 002 applied?
    const m = await db().from('barbers').select('login_token,session_version').limit(1);
    if (m.error) {
      status = 'SETUP_MIGRATION_NEEDED';
      checks.database = 'run supabase/migrations/002_lock_bonus_qr.sql';
    }
  } catch (e) {
    status = e instanceof SetupError ? e.code : 'DB_ERROR';
    checks.database = e instanceof Error ? e.message : String(e);
  }
  if (status === 'ok' && (!checks.adminPassword || !checks.sessionSecret)) status = 'SETUP_MISSING';
  return NextResponse.json({ status, checks }, { headers: { 'Cache-Control': 'no-store' } });
}
