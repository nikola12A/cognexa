import { NextResponse, type NextRequest } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { inboxFileSignedUrl } from '@/lib/warehouse/server/inbox';
import { errorResponse } from '@/lib/warehouse/server/http';

/** GET — redirect to a 60-second signed URL of the inbox item's original photo / PDF. Admin only. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(_req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Не е намерено.' }, { status: 404 });
  try {
    return NextResponse.redirect(await inboxFileSignedUrl(id), { status: 302, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
