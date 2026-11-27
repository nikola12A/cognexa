import { NextResponse } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { loadState, syncLowStockRequests } from '@/lib/warehouse/server/repo';
import { errorResponse } from '@/lib/warehouse/server/http';

/** GET — the whole warehouse state for this tenant. Readable by guests (view-only). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    let state = await loadState();
    // Stock also falls without a write — a batch expiring overnight. An admin's visit
    // files those requests; a guest's read stays a pure read.
    if ((await currentRole()) === 'admin' && (await syncLowStockRequests(state)) > 0) state = await loadState();
    return NextResponse.json(state, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
