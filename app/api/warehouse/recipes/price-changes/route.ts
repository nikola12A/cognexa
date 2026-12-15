import { NextResponse } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { recentRecipeImpacts } from '@/lib/warehouse/server/price-impact';
import { errorResponse } from '@/lib/warehouse/server/http';

/**
 * GET — recipes whose cost moved because of a receipt entered in the last 14 days (badges in
 * Рецептурник). Deterministic, no AI. Admin only (purchase prices).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DAYS = 14;

export async function GET() {
  if ((await currentRole()) !== 'admin') return NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
  try {
    const r = await recentRecipeImpacts(DAYS);
    return NextResponse.json({ ...r, days: DAYS }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
