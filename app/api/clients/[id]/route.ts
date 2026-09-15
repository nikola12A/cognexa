import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import {
  archiveClient,
  MESSAGES,
  RagError,
  renameClient,
  restoreClient,
  toHttpStatus,
} from '@/lib/rag';

export const runtime = 'nodejs';

/**
 * `PATCH /api/clients/{id}` — SCOPE-01 (rename) and SCOPE-10 (archive / restore).
 *
 * THERE IS DELIBERATELY NO `DELETE` HANDLER. SCOPE-10: a client is archived, never removed.
 * `archived: false` is the restore, and it is the only reversal this resource offers
 * because it is the only removal it performs. See `app/api/clients/route.ts`'s header.
 *
 * Both fields are optional individually and at least one must be present — a PATCH with an
 * empty object is a caller bug, not a no-op to be absorbed silently.
 */
const PatchBody = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    // `true` archives, `false` restores. A boolean rather than two verbs in the path
    // because the UI renders one toggle and the two states are exclusive.
    archived: z.boolean().optional(),
  })
  .refine((b) => b.name !== undefined || b.archived !== undefined, {
    message: 'nothing to change',
  });

export async function PATCH(request: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;

    const parsed = PatchBody.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      // Never echo the received payload back — a zod issue tree would.
      return NextResponse.json({ error: MESSAGES.clientNameRequired }, { status: 400 });
    }

    // Order matters when both arrive: rename first, so a failed rename (a duplicate name)
    // does not leave the client archived under a name the user did not intend to keep.
    // Each store call filters by tenant itself and 404s on a row that is not ours.
    if (parsed.data.name !== undefined) {
      await renameClient(id, parsed.data.name);
    }
    if (parsed.data.archived !== undefined) {
      if (parsed.data.archived) await archiveClient(id);
      else await restoreClient(id);
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof RagError) {
      console.error(`[${err.code}]`, err.message, err.cause);
      return NextResponse.json({ error: err.message }, { status: toHttpStatus(err.code) });
    }
    console.error(err);
    return NextResponse.json({ error: MESSAGES.clientSaveFailed }, { status: 500 });
  }
}
