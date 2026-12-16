import { NextResponse, type NextRequest } from 'next/server';
import { currentIdentity, currentRole } from '@/lib/auth/session';
import { confirmEvent, loadEvent } from '@/lib/warehouse/server/events';
import { EventConfirmBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Context = { params: Promise<{ id: string }> };
const forbidden = () => NextResponse.json({ error: 'Само за администратори.' }, { status: 403 });
const notFound = () => NextResponse.json({ error: 'Записът не е намерен.' }, { status: 404 });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_req: NextRequest, ctx: Context) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  try {
    return NextResponse.json(await loadEvent(id), { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest, ctx: Context) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await ctx.params;
  if (!UUID.test(id)) return notFound();
  const body = await parseJson(req, EventConfirmBody);
  if (body instanceof NextResponse) return body;
  try {
    const { fingerprint, ...draft } = body;
    const eventId = await confirmEvent(id, draft, fingerprint, await currentIdentity());
    return NextResponse.json({ eventId }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
