import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { listCalculations, saveCalculation } from '@/lib/warehouse/server/recipe-versions';
import { CalculationBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — the structure's saved calculations, newest first.
 * POST — „Запиши калкулация“: the server computes the costing from the database's
 * current state (prices, norms, nested versions) and stores it FROZEN. The browser
 * sends only the quantity and a note. Admin only. Nothing here moves stock.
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
    const calculations = await listCalculations(id);
    return NextResponse.json({ calculations }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  const body = await parseJson(req, CalculationBody);
  if (body instanceof NextResponse) return body;
  try {
    const calculation = await saveCalculation(id, body.targetQty, body.note);
    return NextResponse.json({ calculation }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
