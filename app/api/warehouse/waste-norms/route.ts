import { NextResponse, type NextRequest } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { createNorm, loadFoodServiceProfile, loadNorms } from '@/lib/warehouse/server/waste-norms';
import { WasteNormBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — the firm's waste / yield norm directory and its „Обществено хранене“ profile.
 * POST — add a norm. Admin only. There is no DELETE: a norm is deactivated
 * (status „Неактивна“) so its history is kept. Norms never move stock.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });

export async function GET() {
  if ((await currentRole()) !== 'admin') return forbidden();
  try {
    const [norms, foodService] = await Promise.all([loadNorms(), loadFoodServiceProfile()]);
    return NextResponse.json({ norms, foodService }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const body = await parseJson(req, WasteNormBody);
  if (body instanceof NextResponse) return body;
  try {
    const id = await createNorm(body);
    return NextResponse.json({ id }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
