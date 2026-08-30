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

/**
 * D-03. Resolves a tenant a caller named explicitly, falling back to the ambient one.
 *
 * The evaluation seam. An evaluation run points at its own tenant so that a demo
 * upload into the UI's tenant cannot move a baseline, and so that a corpus rebuild
 * cannot delete a document the user is about to show a prospect. Passing `undefined`
 * is the ordinary product path and behaves exactly as before.
 *
 * Keeping the fallback HERE, rather than at each call site, is what preserves this
 * file's standing as the only reader of the environment variable naming the tenant.
 */
export async function resolveTenantId(explicit?: string): Promise<string> {
  if (explicit) return explicit;
  return getTenantId();
}
