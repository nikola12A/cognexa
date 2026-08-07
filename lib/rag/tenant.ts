import { RagError } from './errors';

/**
 * Resolves the current tenant id. THE Milestone-2 seam.
 *
 * This is the ONLY file in the repository allowed to read DEFAULT_TENANT_ID.
 *
 * It is `async` even though Milestone 1 needs no await: Milestone 2 replaces the
 * body with `supabase.auth.getUser()`, which is asynchronous. Paying the tax now
 * means that change is confined to this file instead of rippling through every
 * call site (ARCHITECTURE.md Pattern 1).
 */
export async function getTenantId(): Promise<string> {
  const id = process.env.DEFAULT_TENANT_ID;
  if (!id) throw new RagError('CONFIG', 'DEFAULT_TENANT_ID is not set');
  return id;
}
