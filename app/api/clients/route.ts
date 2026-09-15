import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient, listClients, MESSAGES, RagError, toHttpStatus } from '@/lib/rag';

// Edge is forbidden for RAG routes (project instructions): the service-role Postgres
// path wants the Node runtime.
export const runtime = 'nodejs';

// The client list changes from this very screen — create, rename, archive, restore — and
// the reassignment selects on `/documents` and `/chat` read it too. A cached response
// would show a client the user just renamed under its old name.
export const dynamic = 'force-dynamic';

/**
 * `/api/clients` — SCOPE-01.
 *
 * THERE IS NO `DELETE` HANDLER IN THIS DIRECTORY, HERE OR IN `[id]/route.ts`, AND NONE IS
 * TO BE ADDED. SCOPE-10 makes hard deletion a requirement violation, and the cheapest way
 * to guarantee a thing cannot happen is that no code exists to do it — cheaper than a
 * guard, because a guard can be relaxed by someone who does not know why it is there.
 * `lib/rag/store/clients.ts` carries no deletion call either, and
 * `tests/clients.test.mjs` asserts that absence.
 *
 * Every response below is either the projection `listClients` produces — which never
 * carries `tenant_id` — or an error message `lib/rag/` wrote. The request body is never
 * echoed back: a zod issue tree would do exactly that.
 */

const CreateBody = z.object({
  name: z.string().trim().min(1).max(120),
});

/** GET /api/clients — every client of the tenant, archived ones included, with counts. */
export async function GET() {
  try {
    return NextResponse.json({ clients: await listClients() });
  } catch (err) {
    return toResponse(err);
  }
}

/** POST /api/clients — SCOPE-01. 201 on success, 409 on a duplicate name. */
export async function POST(request: NextRequest) {
  try {
    const parsed = CreateBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: MESSAGES.clientNameRequired }, { status: 400 });
    }

    // The tenant is NOT taken from the body and never will be. A client row is the thing
    // scoping is enforced against, so a caller that could name its own tenant would own
    // the entire boundary in one field.
    const client = await createClient(parsed.data.name);
    return NextResponse.json({ client }, { status: 201 });
  } catch (err) {
    return toResponse(err);
  }
}

/**
 * The shared error mapping. `RagError` already carries the status — VALIDATION 400,
 * NOT_FOUND 404, DUPLICATE 409, DATABASE 500 — so the mapping is `toHttpStatus` and not a
 * second table in this file that could disagree with the first.
 */
function toResponse(err: unknown) {
  if (err instanceof RagError) {
    console.error(`[${err.code}]`, err.message, err.cause);
    return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
  }
  console.error(err);
  return NextResponse.json({ error: MESSAGES.clientSaveFailed }, { status: 500 });
}
