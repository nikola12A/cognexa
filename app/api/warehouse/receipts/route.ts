import { NextResponse, type NextRequest } from 'next/server';
import { currentIdentity } from '@/lib/auth/session';
import { createReceipt } from '@/lib/warehouse/server/repo';
import { ReceiptBody } from '@/lib/warehouse/server/schemas';
import { errorResponse } from '@/lib/warehouse/server/http';

/**
 * POST multipart: `data` (JSON, ReceiptBody) + optional `file` (the original photo
 * / PDF). Header and lines are written atomically; the file goes to the private
 * `invoices` bucket. Admin only. Kept under Vercel's 4.5 MB body limit: photos are
 * shrunk in the browser, PDFs capped at 4 MB.
 *
 * Optional `inboxItemId`: the receipt comes from the „Входяща кутия“. The file is then NOT taken
 * from the form — the inbox original is copied in Storage — and the database refuses a second
 * confirmation of the same inbox item (409).
 */
export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_FILE = 4 * 1024 * 1024;
const FILE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  }
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get('data') ?? ''));
  } catch {
    return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  }
  const parsed = ReceiptBody.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'Невалидни данни — проверете полетата.' }, { status: 400 });

  const inboxRaw = form.get('inboxItemId');
  const inboxItemId = typeof inboxRaw === 'string' && inboxRaw ? inboxRaw : undefined;
  if (inboxItemId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(inboxItemId)) {
    return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  }

  const f = inboxItemId ? null : form.get('file');
  let file: { bytes: Uint8Array; type: string; name: string } | undefined;
  if (f instanceof File && f.size > 0) {
    if (!FILE_TYPES.has(f.type)) return NextResponse.json({ error: 'Позволени са JPG, PNG, WEBP и PDF.' }, { status: 415 });
    if (f.size > MAX_FILE) return NextResponse.json({ error: 'Файлът е над 4 MB.' }, { status: 413 });
    file = { bytes: new Uint8Array(await f.arrayBuffer()), type: f.type, name: f.name || 'document' };
  }

  try {
    const result = inboxItemId
      ? await createReceipt(parsed.data, undefined, { inboxItemId, identity: await currentIdentity() })
      : await createReceipt(parsed.data, file);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
