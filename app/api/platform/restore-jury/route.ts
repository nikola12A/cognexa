import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { authSecret } from '@/lib/auth/accounts';
import { codeHint, codeLookupHash, normalizeAccessCode } from '@/lib/auth/codes';
import { accountError, requireOwner } from '@/lib/auth/http';

/**
 * TEMPORARY (to be reverted): restores the two competition-jury accounts after a manual
 * database edit broke them. Owner-only. The codes are typed by the owner on the page,
 * never stored in the repository; only their HMAC goes to the database, computed here
 * with the deployment's AUTH_SECRET (Sensitive in Vercel, so it cannot be done offline).
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEMO_TENANT = '00000000-0000-0000-0000-000000000001';
const IVAN = '2b8cbbd9-e6c7-44c7-b10e-d8d4c4b89840'; // Иван Тестов → admin
const PENCHO = 'ec01d973-e445-4d56-9c65-225673d57575'; // Пенчо Тестов → staff

const Body = z.strictObject({ adminCode: z.string().max(40), staffCode: z.string().max(40) });

export async function POST(req: NextRequest) {
  const me = await requireOwner();
  if (me instanceof NextResponse) return me;
  const parsed = Body.safeParse(await req.json().catch(() => null));
  const adminCode = parsed.success ? normalizeAccessCode(parsed.data.adminCode) : '';
  const staffCode = parsed.success ? normalizeAccessCode(parsed.data.staffCode) : '';
  if (!adminCode || !staffCode || adminCode === staffCode) {
    return NextResponse.json({ error: 'Въведете два различни валидни кода (12 знака).' }, { status: 400 });
  }
  try {
    const secret = authSecret();
    const db = createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });

    // The owner signed in HERE with their code, whose stored hash was made by production —
    // so this deployment's AUTH_SECRET is production's. The codes are verified live afterwards.
    const adminHash = await codeLookupHash(adminCode, secret);
    const staffHash = await codeLookupHash(staffCode, secret);

    // A code already used by someone else (other than these two) must not be taken over.
    const { data: clash } = await db.from('app_users').select('id, name').in('code_hash', [adminHash, staffHash]).not('id', 'in', `(${IVAN},${PENCHO})`);
    if (clash && clash.length) return NextResponse.json({ error: `Кодът вече принадлежи на „${clash[0].name}“.` }, { status: 409 });

    const { data: rows } = await db.from('app_users').select('id, session_epoch').in('id', [IVAN, PENCHO]);
    const epoch = new Map((rows ?? []).map((r) => [r.id, r.session_epoch]));
    if (epoch.size !== 2) return NextResponse.json({ error: 'Двата акаунта на журито не са намерени.' }, { status: 404 });

    // Пенчо first: if Пенчо currently holds the admin code's hash, clear the way for Иван.
    const placeholder = await codeLookupHash(`restore-${Date.now()}`, secret);
    await db.from('app_users').update({ code_hash: placeholder }).eq('id', PENCHO);
    const a = await db.from('app_users').update({
      tenant_id: DEMO_TENANT, role: 'admin', active: true, code_hash: adminHash, code_hint: codeHint(adminCode), session_epoch: (epoch.get(IVAN) ?? 0) + 1,
    }).eq('id', IVAN);
    if (a.error) throw a.error;
    const s = await db.from('app_users').update({
      tenant_id: DEMO_TENANT, role: 'staff', active: true, code_hash: staffHash, code_hint: codeHint(staffCode), session_epoch: (epoch.get(PENCHO) ?? 0) + 1,
    }).eq('id', PENCHO);
    if (s.error) throw s.error;

    return NextResponse.json({ ok: true, admin: codeHint(adminCode), staff: codeHint(staffCode) }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return accountError(err);
  }
}
