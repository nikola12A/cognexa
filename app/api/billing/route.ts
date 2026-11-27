import { NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/auth/http';
import { BillingError, usageSummary } from '@/lib/billing/usage';

/** GET — the signed-in admin's firm: plan, status and this month's usage. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  const me = await requireAdmin();
  if (me instanceof NextResponse) return me;
  try {
    return NextResponse.json(await usageSummary(me.tenantId), { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    const status = err instanceof BillingError ? err.status : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Грешка.' }, { status });
  }
}
