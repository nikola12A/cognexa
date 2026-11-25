import { NextResponse } from 'next/server';
import { loadState } from '@/lib/warehouse/server/repo';
import { errorResponse } from '@/lib/warehouse/server/http';

/** GET — the whole warehouse state for this tenant. Readable by guests (view-only). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return NextResponse.json(await loadState(), { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
