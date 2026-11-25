import { NextResponse, type NextRequest } from 'next/server';
import { receiptFileUrl } from '@/lib/warehouse/server/repo';
import { errorResponse } from '@/lib/warehouse/server/http';

/** GET — redirect to a 60-second signed URL of the receipt's original photo / PDF. Viewable by guests. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Не е намерено.' }, { status: 404 });
  try {
    return NextResponse.redirect(await receiptFileUrl(id), { status: 302, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
