import { NextResponse, type NextRequest } from 'next/server';
import { currentIdentity, currentRole } from '@/lib/auth/session';
import { isConfirmableSales } from '@/lib/warehouse/inbox';
import { getInboxItem } from '@/lib/warehouse/server/inbox';
import { loadState, syncLowStockRequests } from '@/lib/warehouse/server/repo';
import { confirmSale, loadSalesContext, saleResult } from '@/lib/warehouse/server/sales';
import { SaleDraftBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * Automation stage 2 — „Продажби → изписване по рецепта“ for one inbox item.
 * GET  — confirmed: { status: 'confirmed', result } (the same panel every time);
 *        otherwise: { status, confirmable, context } to fill the review screen.
 * POST — SaleDraftBody → the server RE-COMPUTES the proposal (never trusts client quantities) and one
 *        database function writes sale + lines + issues and marks the item confirmed, exactly once
 *        (a second confirm is 409). Then the existing low-stock mechanism runs, as after any issue.
 * Admin only.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const notFound = () => NextResponse.json({ error: 'Не е намерено.' }, { status: 404 });
const noStore = { 'Cache-Control': 'no-store' };

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  try {
    const item = await getInboxItem(id);
    if (item.kind !== 'sales') return NextResponse.json({ error: 'Този запис не е продажба.' }, { status: 422 });
    if (item.status === 'confirmed' && item.saleId) {
      return NextResponse.json({ status: 'confirmed', item, result: await saleResult(id) }, { headers: noStore });
    }
    return NextResponse.json(
      { status: item.status, confirmable: isConfirmableSales(item.kind, item.status), context: await loadSalesContext(id) },
      { headers: noStore },
    );
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  const body = await parseJson(req, SaleDraftBody);
  if (body instanceof NextResponse) return body;
  try {
    const saleId = await confirmSale(id, body, await currentIdentity());
    // Stock just went down: anything now below its minimum files a request (same as POST /api/warehouse/issues).
    const filed = await syncLowStockRequests();
    const state = await loadState();
    return NextResponse.json({ saleId, filed, result: await saleResult(id, state) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
