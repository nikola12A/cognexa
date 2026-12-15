import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { classifyInputKind } from '@/lib/warehouse/inbox';
import { createInboxUpload } from '@/lib/warehouse/server/inbox';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * POST { filename, mimeType, byteSize } — a signed upload URL for ONE inbox file. The browser PUTs the
 * bytes straight to Supabase Storage; no route ever receives the file (Vercel's 4.5 MB body cap).
 * Admin only. Text files (.txt / .csv) are read in the browser and sent as text instead.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });

const Body = z.object({
  filename: z.string().min(1).max(300),
  mimeType: z.string().max(200),
  byteSize: z.number().int().positive(),
});

export async function POST(req: NextRequest) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const body = await parseJson(req, Body);
  if (body instanceof NextResponse) return body;
  const kind = classifyInputKind(body.mimeType, body.filename, body.byteSize);
  if (!kind.ok) return NextResponse.json({ error: kind.message }, { status: kind.status });
  if (kind.kind !== 'file') {
    return NextResponse.json({ error: 'Текстовите файлове се изпращат като текст.' }, { status: 400 });
  }
  try {
    return NextResponse.json(await createInboxUpload(body.filename), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
