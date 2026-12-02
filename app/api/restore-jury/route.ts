import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { authSecret } from '@/lib/auth/accounts';
import { codeHint, codeLookupHash, generateAccessCode, normalizeAccessCode } from '@/lib/auth/codes';
import { accountError } from '@/lib/auth/http';

/**
 * TEMPORARY (to be reverted): restores the two competition-jury accounts after a manual
 * database edit broke them, and can issue the owner a fresh code (the old one was lost).
 *
 * Works ONLY on a Vercel preview deployment, which is behind Vercel Authentication
 * (only the project owner's Vercel account reaches it). The middleware lets this path
 * through without an app session on preview only; production returns 404 here.
 * AUTH_SECRET is Sensitive in Vercel, so the hashes must be computed by the deployment.
 * The codes are typed on the page, never stored in the repository.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const DEMO_TENANT = '00000000-0000-0000-0000-000000000001';
const OWNER = '435bb89c-fded-4721-a6ad-227fd49d27eb'; // Никола Георгиев (owner)
const IVAN = '2b8cbbd9-e6c7-44c7-b10e-d8d4c4b89840'; // Иван Тестов → admin
const PENCHO = 'ec01d973-e445-4d56-9c65-225673d57575'; // Пенчо Тестов → staff

const Body = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('jury'), adminCode: z.string().max(40), staffCode: z.string().max(40) }),
  z.strictObject({ action: z.literal('owner') }),
]);

function db() {
  return createClient<Database>(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
}

export async function POST(req: NextRequest) {
  if (process.env.VERCEL_ENV !== 'preview') return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  try {
    const secret = authSecret();
    const c = db();

    if (parsed.data.action === 'owner') {
      const { data: o } = await c.from('app_users').select('session_epoch').eq('id', OWNER).single();
      if (!o) return NextResponse.json({ error: 'Собственикът не е намерен.' }, { status: 404 });
      const code = generateAccessCode();
      const { error } = await c.from('app_users').update({
        code_hash: await codeLookupHash(code, secret), code_hint: codeHint(code), session_epoch: o.session_epoch + 1,
      }).eq('id', OWNER);
      if (error) throw error;
      return NextResponse.json({ ok: true, code }, { headers: { 'cache-control': 'no-store' } });
    }

    const adminCode = normalizeAccessCode(parsed.data.adminCode);
    const staffCode = normalizeAccessCode(parsed.data.staffCode);
    if (!adminCode || !staffCode || adminCode === staffCode) {
      return NextResponse.json({ error: 'Въведете два различни валидни кода (12 знака).' }, { status: 400 });
    }
    const adminHash = await codeLookupHash(adminCode, secret);
    const staffHash = await codeLookupHash(staffCode, secret);

    // A code already used by someone other than these two must not be taken over.
    const { data: clash } = await c.from('app_users').select('id, name').in('code_hash', [adminHash, staffHash]).not('id', 'in', `(${IVAN},${PENCHO})`);
    if (clash && clash.length) return NextResponse.json({ error: `Кодът вече принадлежи на „${clash[0].name}“.` }, { status: 409 });

    const { data: rows } = await c.from('app_users').select('id, session_epoch').in('id', [IVAN, PENCHO]);
    const epoch = new Map((rows ?? []).map((r) => [r.id, r.session_epoch]));
    if (epoch.size !== 2) return NextResponse.json({ error: 'Двата акаунта на журито не са намерени.' }, { status: 404 });

    // Пенчо may currently hold one of the two hashes: park it first so the unique index never trips.
    await c.from('app_users').update({ code_hash: await codeLookupHash(`restore-${crypto.randomUUID()}`, secret) }).eq('id', PENCHO);
    const a = await c.from('app_users').update({
      tenant_id: DEMO_TENANT, role: 'admin', active: true, code_hash: adminHash, code_hint: codeHint(adminCode), session_epoch: (epoch.get(IVAN) ?? 0) + 1,
    }).eq('id', IVAN);
    if (a.error) throw a.error;
    const s = await c.from('app_users').update({
      tenant_id: DEMO_TENANT, role: 'staff', active: true, code_hash: staffHash, code_hint: codeHint(staffCode), session_epoch: (epoch.get(PENCHO) ?? 0) + 1,
    }).eq('id', PENCHO);
    if (s.error) throw s.error;

    return NextResponse.json({ ok: true, admin: codeHint(adminCode), staff: codeHint(staffCode) }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return accountError(err);
  }
}
