import { RagError } from './errors';
import { TENANT_HEADER } from '../auth/roles';

/**
 * Resolves the current tenant (firm) id. THE multi-tenancy seam.
 *
 * Inside a request: the firm of the signed-in person, set by the middleware from a
 * verified session and the person's live row (TENANT_HEADER — always overwritten, so
 * never client-controlled). A request with no such header is refused rather than
 * defaulted: falling back to a fixed firm inside a request is exactly how one firm
 * would come to see another's data.
 *
 * Outside a request (operator scripts, evaluation runs): DEFAULT_TENANT_ID. This file
 * stays the only reader of that variable.
 */
export async function getTenantId(): Promise<string> {
  let requestHeaders: Headers | null = null;
  try {
    const { headers } = await import('next/headers');
    requestHeaders = await headers();
  } catch {
    requestHeaders = null; // not inside a Next.js request
  }
  if (requestHeaders) {
    const id = requestHeaders.get(TENANT_HEADER);
    if (!id) throw new RagError('CONFIG', 'No signed-in firm for this request');
    return id;
  }
  const id = process.env.DEFAULT_TENANT_ID;
  if (!id) throw new RagError('CONFIG', 'DEFAULT_TENANT_ID is not set');
  return id;
}

/**
 * D-03. Resolves a tenant a caller named explicitly, falling back to the ambient one.
 * The evaluation seam: an evaluation run points at its own tenant.
 */
export async function resolveTenantId(explicit?: string): Promise<string> {
  if (explicit) return explicit;
  return getTenantId();
}
