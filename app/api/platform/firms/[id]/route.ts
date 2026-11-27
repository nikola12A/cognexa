import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { resetFirmAdminCode, setFirmActive } from '@/lib/auth/accounts';
import { accountError, requireOwner } from '@/lib/auth/http';

/** The owner stops or restores a firm, or issues a new code for one of its admins (returned ONCE). */
export const runtime = 'nodejs';

const Body = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('deactivate') }),
  z.strictObject({ action: z.literal('activate') }),
  z.strictObject({ action: z.literal('reset-admin'), userId: z.string().uuid() }),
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
    await setFirmActive(id, parsed.data.action === 'activate', me.tenantId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return accountError(err);
  }
}
