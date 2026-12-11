import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { loadNormWithHistory, updateNorm } from '@/lib/warehouse/server/waste-norms';
import { WasteNormBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — one norm with its change history (who, when, field, old → new).
 * PUT — edit it (the database journals every changed field). Admin only.
 * No DELETE by design: deactivate with status „Неактивна“.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validId = (id: string) => z.string().uuid().safeParse(id).success;
const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const badRequest = () => NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  try {
    const result = await loadNormWithHistory(id);
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  const body = await parseJson(req, WasteNormBody);
  if (body instanceof NextResponse) return body;
  try {
    await updateNorm(id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
