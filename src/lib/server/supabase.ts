import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | null = null;

/** Configuration problem → reported to the UI with a precise code (never a bare 500). */
export class SetupError extends Error {
  constructor(public code: 'SETUP_MISSING' | 'SETUP_WRONG_KEY' | 'SETUP_DB_PERMISSION' | 'SETUP_SCHEMA_MISSING' | 'SETUP_MIGRATION_NEEDED', message?: string) {
    super(message || code);
  }
}

/**
 * Server key. Supabase now offers two formats – both work:
 *   - new:    SUPABASE_SECRET_KEY        = sb_secret_...
 *   - legacy: SUPABASE_SERVICE_ROLE_KEY  = eyJhbGciOi... (service_role JWT)
 * The publishable / anon key CANNOT be used here: every table is locked by RLS.
 */
export function serverKey(): string | undefined {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || undefined;
}

export function keyKind(key: string | undefined): 'missing' | 'secret' | 'service_role' | 'publishable' | 'anon' | 'unknown' {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'secret';
  if (key.startsWith('sb_publishable_')) return 'publishable';
  if (key.startsWith('eyJ')) {
    try {
      const payload = JSON.parse(Buffer.from(key.split('.')[1], 'base64url').toString());
      return payload.role === 'service_role' ? 'service_role' : 'anon';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

/** Server-only Supabase client using the secret / service_role key (bypasses RLS). */
export function db(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = serverKey();
  if (!url || !key) throw new SetupError('SETUP_MISSING');
  const kind = keyKind(key);
  if (kind === 'publishable' || kind === 'anon') throw new SetupError('SETUP_WRONG_KEY');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return client;
}

/** Throw on Supabase errors, return data. Permission / schema problems become SetupErrors. */
export function must<T>(res: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (res.error) {
    const { code, message } = res.error;
    if (code === '42501' || /permission denied/i.test(message)) throw new SetupError('SETUP_DB_PERMISSION', message);
    if (code === '42703' || code === 'PGRST204' || /column .* does not exist/i.test(message))
      throw new SetupError('SETUP_MIGRATION_NEEDED', message);
    if ((code === '42883' || code === 'PGRST202') && /bonus|flush/i.test(message)) throw new SetupError('SETUP_MIGRATION_NEEDED', message);
    if (code === '42P01' || code === 'PGRST205' || /does not exist|could not find the table/i.test(message))
      throw new SetupError('SETUP_SCHEMA_MISSING', message);
    throw new Error(message);
  }
  return res.data as T;
}
