import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { renamePerson, resetCode, setActive } from '@/lib/auth/accounts';
import { accountError, requireAdmin } from '@/lib/auth/http';
import { BillingError, assertCanAddPerson } from '@/lib/billing/usage';

/** A new code (returned ONCE), or stop / restore access — only for people of the admin's own firm. */
export const runtime = 'nodejs';

const Body = z.discriminatedUnion('action', [
  z.strictObject({ action: z.enum(['reset', 'deactivate', 'activate']) }),
  z.strictObject({ action: z.literal('rename'), name: z.string().trim().min(1).max(80) }),
]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireAdmin();
  if (me instanceof NextResponse) return me;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  try {
    if (parsed.data.action === 'rename') {
      await renamePerson(id, me.tenantId, parsed.data.name);
      return NextResponse.json({ ok: true });
    }
    if (parsed.data.action === 'reset') {
      const code = await resetCode(id, me.tenantId, me.userId);
      return NextResponse.json({ code }, { headers: { 'cache-control': 'no-store' } });
    }
    if (parsed.data.action === 'activate') await assertCanAddPerson(me.tenantId);
    await setActive(id, me.tenantId, parsed.data.action === 'activate', me.userId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
    return accountError(err);
  }
}
