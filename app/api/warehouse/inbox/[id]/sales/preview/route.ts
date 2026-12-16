import { NextResponse, type NextRequest } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { previewSale } from '@/lib/warehouse/server/sales';
import { SaleDraftBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * POST SaleDraftBody → the proposed issue: recipes exploded to stock articles at gross quantities
 * (losses, nested), FEFO by batch in the chosen warehouse, shortages, warnings. READ ONLY — nothing
 * is written. The confirmation re-computes the same thing on the server. Admin only.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return NextResponse.json({ error: 'Не е намерено.' }, { status: 404 });
  const body = await parseJson(req, SaleDraftBody);
  if (body instanceof NextResponse) return body;
  try {
    return NextResponse.json({ preview: await previewSale(id, body) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
