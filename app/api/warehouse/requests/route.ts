import { NextResponse, type NextRequest } from 'next/server';
import { currentIdentity, currentRole } from '@/lib/auth/session';
import { countPendingRequests, createRequest, syncLowStockRequests } from '@/lib/warehouse/server/repo';
import { RequestBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * POST — a new purchase request. The ONE warehouse write a guest may make (owner's
 * decision, 2026-11-26): a storekeeper on the guest login flags what is running out.
 * It changes no stock; an admin decides on it. The role is recorded from the
 * middleware-verified header.
 */
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await parseJson(req, RequestBody);
  if (body instanceof NextResponse) return body;
  try {
    // The signed-in person's own name, never a typed one: a request says who really sent it.
    const me = await currentIdentity();
    const requestedBy = me?.name || body.requestedBy;
    return NextResponse.json({ id: await createRequest({ ...body, requestedBy }, await currentRole()) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}

/** GET — the number of requests waiting for a decision (admin header badge; guests are closed out by the middleware). */
export async function GET() {
  try {
    await syncLowStockRequests();
    return NextResponse.json({ pending: await countPendingRequests() }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
