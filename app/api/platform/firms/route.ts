import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createFirm, listFirms } from '@/lib/auth/accounts';
import { accountError, requireOwner } from '@/lib/auth/http';

/** The platform owner's console: every firm, and a new one with its first admin (code returned ONCE). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const me = await requireOwner();
  if (me instanceof NextResponse) return me;
  try {
    return NextResponse.json({ firms: await listFirms(), ownTenantId: me.tenantId }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return accountError(err);
  }
}

const Body = z.strictObject({ firmName: z.string().trim().min(1).max(120), adminName: z.string().trim().min(1).max(80) });

export async function POST(req: NextRequest) {
  const me = await requireOwner();
  if (me instanceof NextResponse) return me;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Въведете име на фирмата и на администратора.' }, { status: 400 });
  try {
    const { firmId, code } = await createFirm(parsed.data.firmName, parsed.data.adminName, me.userId, 'owner');
    return NextResponse.json({ firmId, code }, { status: 201, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return accountError(err);
  }
}
