import { NextResponse } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { loadState, syncLowStockRequests } from '@/lib/warehouse/server/repo';
import { redactForStaff } from '@/lib/warehouse/redact';
import { errorResponse } from '@/lib/warehouse/server/http';

/** GET — the whole warehouse state for this tenant. Readable by guests (view-only). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const role = await currentRole();
    let state = await loadState();
    // Stock also falls without a write — a batch expiring overnight. An admin's visit
    // files those requests; a guest's read stays a pure read.
    if (role === 'admin' && (await syncLowStockRequests(state)) > 0) state = await loadState();
    // Staff never receive prices, invoice details or suppliers' firm data.
    if (role !== 'admin') {
      state = redactForStaff(state);
      for (const r of state.requests) if (r.forEvent) {
        delete r.eventId;
        r.note = '';
      }
    }
    return NextResponse.json(state, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
