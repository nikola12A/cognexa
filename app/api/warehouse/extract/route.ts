import { NextResponse, type NextRequest } from 'next/server';
import { extractDocument, ExtractionError } from '@/lib/warehouse/extract';
import { BillingError, takeAi } from '@/lib/billing/usage';

/**
 * POST /api/warehouse/extract — multipart form with one `file` (photo or PDF of a
 * supplier invoice / delivery note). Returns the extracted, normalised data for
 * the user to confirm. Stores nothing.
 *
 * Admin-only: the middleware's guest allowlist does not include it. Size is capped
 * below Vercel's 4.5 MB request limit; phone photos are downscaled in the browser
 * before upload, so they arrive well under it.
 */
export const runtime = 'nodejs';
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Липсва файл.' }, { status: 400 });
  if (!ALLOWED.has(file.type)) return NextResponse.json({ error: 'Позволени са JPG, PNG, WEBP и PDF.' }, { status: 415 });
  if (file.size === 0) return NextResponse.json({ error: 'Файлът е празен.' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Файлът е над 4 MB. За PDF — разделете го; снимките се смаляват автоматично.' }, { status: 413 });

  try {
    // The firm's plan and monthly limit for invoice readings — only a valid file is counted.
    try {
      await takeAi('extract');
    } catch (err) {
      if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
      throw err;
    }
    const doc = await extractDocument({ data: new Uint8Array(await file.arrayBuffer()), mediaType: file.type, filename: file.name || 'document' });
    return NextResponse.json({ document: doc });
  } catch (err) {
    console.error('[EXTRACT]', err);
    const message = err instanceof ExtractionError ? err.message : 'Документът не можа да бъде прочетен. Опитайте с по-ясна снимка или въведете ръчно.';
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
