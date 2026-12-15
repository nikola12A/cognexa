import { NextResponse, type NextRequest } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { inboxItemForReceipt } from '@/lib/warehouse/server/inbox';
import { receiptImpact } from '@/lib/warehouse/server/price-impact';
import { errorResponse } from '@/lib/warehouse/server/http';

/**
 * GET — what this receipt did to prices: article changes and every affected recipe (nested too),
 * plus the inbox item it came from, if any. Deterministic, no AI. Admin only (purchase prices).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Не е намерено.' }, { status: 404 });
  try {
    const [impact, inbox] = await Promise.all([receiptImpact(id), inboxItemForReceipt(id)]);
    return NextResponse.json({ inbox, ...impact }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
