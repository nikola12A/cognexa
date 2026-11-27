import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { SESSION_COOKIE } from '@/lib/auth/gate';
import { BUSINESS_TYPES } from '@/lib/auth/business';
import { SESSION_TTL_SECONDS, clientKeyHash, signSession } from '@/lib/auth/codes';
import {
  AccountError, SIGNUP_LIMIT_GLOBAL, SIGNUP_LIMIT_PER_CLIENT, authSecret, createFirm, recordSignup, signupCounts, touchLogin,
} from '@/lib/auth/accounts';

/**
 * POST /api/auth/register — a business registers itself (public).
 *
 * Creates the firm and its first admin, signs that admin in, and returns their
 * access code ONCE. Guarded against abuse without third-party services: a hidden
 * honeypot field, a per-client limit (3 a day) and a platform-wide limit (50 a day),
 * so a script cannot mint thousands of firms. The contact is stored, not verified —
 * there is no e-mail sending yet; it is how the owner reaches the firm and re-issues
 * a lost code.
 */
export const runtime = 'nodejs';

const Body = z.object({
  firmName: z.string().trim().min(2).max(120),
  businessType: z.enum(BUSINESS_TYPES),
  adminName: z.string().trim().min(2).max(80),
  email: z.string().trim().max(200).email(),
  phone: z.string().trim().min(6).max(40).regex(/^[+\d\s()/-]+$/),
  consent: z.literal(true),
  /** Honeypot: invisible to people, filled in by naive bots. */
  website: z.string().max(0).optional(),
});

const FIELD_ERRORS: Record<string, string> = {
  firmName: 'Въведете името на фирмата (поне 2 знака).',
  businessType: 'Изберете вид дейност.',
  adminName: 'Въведете вашето име (поне 2 знака).',
  email: 'Имейлът не е валиден. Използвайте латински букви, напр. ivan@firma.bg.',
  phone: 'Телефонът не е валиден — само цифри, интервали и +, напр. +359 88 123 4567.',
  consent: 'Моля, потвърдете съгласието.',
};

const TOO_MANY = 'Твърде много регистрации от това място днес. Опитайте утре или се свържете с нас.';

export async function POST(req: NextRequest) {
  try {
    const raw = await req.json().catch(() => null);
    const parsed = Body.safeParse(raw);
    if (!parsed.success) {
      // Name the first field that is wrong, so a person can fix it. A filled honeypot
      // gets the generic answer: nothing to learn from it.
      const field = String(parsed.error.issues[0]?.path[0] ?? '');
      return NextResponse.json({ error: FIELD_ERRORS[field] ?? 'Проверете полетата — всички са задължителни.', field }, { status: 400 });
    }
    const secret = authSecret();
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
    const key = await clientKeyHash(`signup:${ip}`, secret);
    const counts = await signupCounts(key);
    if (counts.client >= SIGNUP_LIMIT_PER_CLIENT || counts.global >= SIGNUP_LIMIT_GLOBAL) {
      console.warn('[AUTH] signup throttled client=%d global=%d', counts.client, counts.global);
      return NextResponse.json({ error: TOO_MANY }, { status: 429 });
    }

    const d = parsed.data;
    const { firmId, admin, code } = await createFirm(d.firmName, d.adminName, null, 'self', {
      businessType: d.businessType, contactName: d.adminName, contactEmail: d.email, contactPhone: d.phone,
    });
    await recordSignup(key, firmId);
    console.info('[AUTH] self-signup firm=%s type=%s', firmId, d.businessType);

    const token = await signSession(
      { u: admin.id, t: firmId, e: admin.sessionEpoch, x: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS },
      secret,
    );
    await touchLogin(admin.id);
    const res = NextResponse.json({ ok: true, code }, { status: 201, headers: { 'cache-control': 'no-store' } });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  } catch (err) {
    if (err instanceof AccountError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[AUTH] register', err);
    return NextResponse.json({ error: 'Регистрацията не успя. Опитайте отново.' }, { status: 500 });
  }
}
