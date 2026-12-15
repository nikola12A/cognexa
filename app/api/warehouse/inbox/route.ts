import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentIdentity, currentRole } from '@/lib/auth/session';
import { BillingError, takeAi } from '@/lib/billing/usage';
import { classifyInboxInput } from '@/lib/warehouse/extract/classify';
import type { InboxClassification } from '@/lib/warehouse/extract/inbox-schema';
import {
  classifyInputKind, INBOX_KINDS, INBOX_STATUSES, TEXT_MAX, TEXTFILE_MAX,
} from '@/lib/warehouse/inbox';
import {
  createInboxItem, downloadInboxFile, inboxCatalog, isOwnInboxPath, listInboxItems, type InboxInput, type InboxSource,
} from '@/lib/warehouse/server/inbox';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * „Входяща кутия“.
 * GET ?status=&kind= — the firm's inbox, newest first.
 * POST { text } | { text, fileName } (a .txt / .csv read in the browser) | { file: { path, … } } (already
 *   uploaded to Storage via a signed URL) — classify with ONE AI call and store. The AI only proposes:
 *   nothing reaches stock from here. If the AI fails, the item is STILL stored (kind 'unclear').
 * Admin only.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });

const AI_FAILED = 'Автоматичното разпознаване не успя — изберете вид.';

const Body = z.union([
  z.object({ text: z.string().min(1).max(TEXTFILE_MAX), fileName: z.string().max(300).optional() }),
  z.object({
    file: z.object({
      path: z.string().min(1).max(500),
      mimeType: z.string().max(200),
      filename: z.string().min(1).max(300),
      byteSize: z.number().int().positive(),
    }),
  }),
]);

export async function GET(req: NextRequest) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const sp = req.nextUrl.searchParams;
  const status = sp.get('status') || undefined;
  const kind = sp.get('kind') || undefined;
  if (status && !(INBOX_STATUSES as readonly string[]).includes(status)) return NextResponse.json({ error: 'Невалиден филтър.' }, { status: 400 });
  if (kind && !(INBOX_KINDS as readonly string[]).includes(kind)) return NextResponse.json({ error: 'Невалиден филтър.' }, { status: 400 });
  try {
    const items = await listInboxItems({
      status: status as (typeof INBOX_STATUSES)[number] | undefined,
      kind: kind as (typeof INBOX_KINDS)[number] | undefined,
    });
    return NextResponse.json({ items }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const body = await parseJson(req, Body);
  if (body instanceof NextResponse) return body;

  let input: InboxInput;
  if ('text' in body) {
    const text = body.text.trim();
    if (!text) return NextResponse.json({ error: 'Напишете нещо или качете файл.' }, { status: 400 });
    if (body.fileName) {
      const k = classifyInputKind('', body.fileName, new TextEncoder().encode(text).length);
      if (!k.ok) return NextResponse.json({ error: k.message }, { status: k.status });
      if (k.kind !== 'text-file') return NextResponse.json({ error: 'Невалиден файл.' }, { status: 400 });
    } else if (text.length > TEXT_MAX) {
      return NextResponse.json({ error: `Текстът е твърде дълъг (до ${TEXT_MAX.toLocaleString('bg-BG')} знака).` }, { status: 413 });
    }
    input = { source: 'text', text, fileName: body.fileName };
  } else {
    const f = body.file;
    const k = classifyInputKind(f.mimeType, f.filename, f.byteSize);
    if (!k.ok) return NextResponse.json({ error: k.message }, { status: k.status });
    if (k.kind !== 'file') return NextResponse.json({ error: 'Невалиден файл.' }, { status: 400 });
    try {
      if (!(await isOwnInboxPath(f.path))) return NextResponse.json({ error: 'Невалиден файл.' }, { status: 400 });
    } catch (err) {
      return errorResponse(err);
    }
    input = { source: 'file', path: f.path, fileName: f.filename, mimeType: k.mediaType, byteSize: f.byteSize };
  }

  try {
    // The firm's plan and monthly limit — one inbox reading counts as one invoice reading.
    try {
      await takeAi('extract');
    } catch (err) {
      if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }

    let source: InboxSource;
    if (input.source === 'text') source = { text: input.text };
    else source = await downloadInboxFile(input.path, input.mimeType, input.fileName);

    let classification: InboxClassification | null = null;
    try {
      // Best effort: without the catalog the AI still reads the document, it just cannot align names.
      const catalog = await inboxCatalog().catch(() => undefined);
      classification = await classifyInboxInput(source, catalog);
    } catch (err) {
      console.error('[INBOX] classify', err);
    }
    const item = await createInboxItem(input, classification, await currentIdentity(), classification ? undefined : AI_FAILED);
    return NextResponse.json({ item }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
