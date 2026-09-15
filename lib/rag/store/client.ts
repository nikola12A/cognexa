import 'server-only';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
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
 * The `createClient<Database>` generic makes every query in this codebase
 * type-checked against the real schema in `supabase/migrations/`. Regenerate
 * `lib/database.types.ts` with `npm run db:types` after every migration.
 */
export function ragClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new RagError('CONFIG', 'Supabase environment variables are not set');
  }
  return createClient<Database>(url, key, { auth: { persistSession: false } });
}

/** The typed Supabase client returned by {@link ragClient}. */
export type RagClient = ReturnType<typeof ragClient>;

export type DocumentRow = Database['public']['Tables']['documents']['Row'];
export type DocumentInsert = Database['public']['Tables']['documents']['Insert'];
export type DocumentUpdate = Database['public']['Tables']['documents']['Update'];

export type ChunkRow = Database['public']['Tables']['chunks']['Row'];
export type ChunkInsert = Database['public']['Tables']['chunks']['Insert'];

/** The fused, client-scoped retrieval function's argument and row shapes, taken straight
 *  from the generated schema types so a migration that changes either is a compile error
 *  at the call site rather than a runtime surprise. Renamed in 05-10 and again in 06-03,
 *  each time with the function. The Args type is where SCOPE-05 is actually enforced:
 *  `p_client_ids` is generated WITHOUT a `?` because the SQL parameter has no default. */
export type SearchChunksScopedArgs =
  Database['public']['Functions']['search_chunks_scoped']['Args'];
export type SearchChunksScopedResult =
  Database['public']['Functions']['search_chunks_scoped']['Returns'][number];
