import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createPerson, listPeople, renameFirm } from '@/lib/auth/accounts';
import { accountError, requireAdmin } from '@/lib/auth/http';
import { BillingError, assertCanAddPerson } from '@/lib/billing/usage';

/** The admin's own firm's people: list, and add one (the new code is returned ONCE). */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const me = await requireAdmin();
  if (me instanceof NextResponse) return me;
  try {
    return NextResponse.json({ people: await listPeople(me.tenantId), me: me.userId, firmName: me.tenantName }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
    return accountError(err);
  }
}

const Body = z.strictObject({ name: z.string().trim().min(1).max(80), role: z.enum(['admin', 'staff']) });

export async function POST(req: NextRequest) {
  const me = await requireAdmin();
  if (me instanceof NextResponse) return me;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Въведете име и роля.' }, { status: 400 });
  try {
    await assertCanAddPerson(me.tenantId);
    const { person, code } = await createPerson(me.tenantId, parsed.data.name, parsed.data.role, me.userId);
    return NextResponse.json({ person, code }, { status: 201, headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
    return accountError(err);
  }
}

const FirmBody = z.strictObject({ firmName: z.string().trim().min(2).max(120) });

/** PATCH — the admin corrects their firm's name. */
export async function PATCH(req: NextRequest) {
  const me = await requireAdmin();
  if (me instanceof NextResponse) return me;
  const parsed = FirmBody.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Въведете името на фирмата (поне 2 знака).' }, { status: 400 });
  try {
    await renameFirm(me.tenantId, parsed.data.firmName);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return accountError(err);
  }
}
