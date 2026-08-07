import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { RagError } from '../errors';

/**
 * The ONLY Supabase client factory in the codebase. The other Milestone-2 seam.
 *
 * Uses the service-role key, so it bypasses RLS entirely: every query built on
 * top of this client MUST filter `tenant_id` explicitly in application code.
 *
 * `import 'server-only'` above turns an accidental client-component import into
 * a build error rather than a leaked service-role key.
 *
 * The `createClient<Database>` generic is added in plan 01-02, after typegen.
 */
export function ragClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new RagError('CONFIG', 'Supabase environment variables are not set');
  }
  return createClient(url, key, { auth: { persistSession: false } });
}
