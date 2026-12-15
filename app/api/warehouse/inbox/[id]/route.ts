import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentIdentity, currentRole } from '@/lib/auth/session';
import { BillingError, takeAi } from '@/lib/billing/usage';
import { extractDocument, ExtractionError } from '@/lib/warehouse/extract';
import type { ExtractedDocument } from '@/lib/warehouse/extract/schema';
import { canSetKind, INBOX_KINDS } from '@/lib/warehouse/inbox';
import { getInboxItem, inboxCatalog, loadInboxSource, rejectInboxItem, setInboxKind } from '@/lib/warehouse/server/inbox';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — one inbox item (with `fileUrl` when it has a stored file).
 * PATCH { action: 'set_kind', kind } — a human picks the kind. Re-labelling to „Фактура“ an item that has no
 *   invoice data yet reads it with the EXISTING invoice extraction (one more AI reading).
 * PATCH { action: 'reject' } — any open item.
 * Admin only.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => NextResponse.json({ error: 'Не е намерено.' }, { status: 404 });

const Patch = z.union([
  z.object({ action: z.literal('set_kind'), kind: z.enum(INBOX_KINDS) }),
  z.object({ action: z.literal('reject') }),
]);

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  try {
    return NextResponse.json({ item: await getInboxItem(id) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PATCH(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  const body = await parseJson(req, Patch);
  if (body instanceof NextResponse) return body;
  const identity = await currentIdentity();
  try {
    if (body.action === 'reject') return NextResponse.json({ item: await rejectInboxItem(id, identity) });

    const cur = await getInboxItem(id);
    if (!canSetKind(cur.status)) return NextResponse.json({ error: 'Този запис вече е потвърден или отхвърлен.' }, { status: 409 });
    let extracted: ExtractedDocument | undefined;
    if (body.kind === 'invoice' && !cur.extracted) {
      try {
        await takeAi('extract');
      } catch (err) {
        if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
        throw err;
      }
      try {
        extracted = await extractDocument(await loadInboxSource(id), await inboxCatalog().catch(() => undefined));
      } catch (err) {
        if (!(err instanceof ExtractionError)) console.error('[INBOX] extract', err);
        // Still let the human mark it as an invoice; the confirmation screen is then filled by hand.
        extracted = undefined;
      }
    }
    return NextResponse.json({ item: await setInboxKind(id, body.kind, identity, extracted) });
  } catch (err) {
    return errorResponse(err);
  }
}
