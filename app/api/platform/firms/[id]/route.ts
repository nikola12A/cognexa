import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { resetFirmAdminCode, setFirmActive } from '@/lib/auth/accounts';
import { accountError, requireOwner } from '@/lib/auth/http';
import { BillingError, setFirmPlan } from '@/lib/billing/usage';

/** The owner stops or restores a firm, or issues a new code for one of its admins (returned ONCE). */
export const runtime = 'nodejs';

const Body = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('deactivate') }),
  z.strictObject({ action: z.literal('activate') }),
  z.strictObject({ action: z.literal('reset-admin'), userId: z.string().uuid() }),
  z.strictObject({ action: z.literal('set-plan'), plan: z.enum(['trial', 'start', 'pro', 'max', 'internal']) }),
  z.strictObject({ action: z.literal('extend-trial'), days: z.number().int().min(1).max(90) }),
  z.strictObject({ action: z.literal('mark-paid'), months: z.number().int().min(1).max(24) }),
]);

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireOwner();
  if (me instanceof NextResponse) return me;
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  try {
    if (parsed.data.action === 'reset-admin') {
      const out = await resetFirmAdminCode(parsed.data.userId, me.userId);
      return NextResponse.json(out, { headers: { 'cache-control': 'no-store' } });
    }
    const a = parsed.data;
    if (a.action === 'set-plan') await setFirmPlan(id, { plan: a.plan });
    else if (a.action === 'extend-trial') await setFirmPlan(id, { extendTrialDays: a.days });
    else if (a.action === 'mark-paid') await setFirmPlan(id, { paidMonths: a.months });
    else await setFirmActive(id, a.action === 'activate', me.tenantId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof BillingError) return NextResponse.json({ error: err.message }, { status: err.status });
    return accountError(err);
  }
}
