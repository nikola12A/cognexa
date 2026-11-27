import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { SESSION_COOKIE } from '@/lib/auth/gate';
import { SESSION_TTL_SECONDS, clientKeyHash, normalizeAccessCode, signSession } from '@/lib/auth/codes';
import { AccountError, MAX_FAILURES, authSecret, findPersonByCode, recentFailures, recordFailure, touchLogin } from '@/lib/auth/accounts';

export const runtime = 'nodejs';

const LoginBody = z.object({ password: z.string().min(1).max(100) });

const WRONG = 'Грешен код за достъп / Wrong access code';
const THROTTLED = 'Твърде много грешни опити. Опитайте отново след 15 минути.';

/**
 * Sign in with a personal access code. The code identifies the person, and through
 * them the firm and the role. Failed attempts are counted per client (hashed IP) and
 * throttled; one message for every failure, so a response never reveals whether a
 * code exists or was deactivated.
 */
export async function POST(req: NextRequest) {
  try {
    const secret = authSecret();
    const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'unknown';
    const key = await clientKeyHash(ip, secret);
    if ((await recentFailures(key)) >= MAX_FAILURES) return NextResponse.json({ error: THROTTLED }, { status: 429 });

    const parsed = LoginBody.safeParse(await req.json().catch(() => null));
    const code = parsed.success ? normalizeAccessCode(parsed.data.password) : '';
    const person = code ? await findPersonByCode(code) : null;
    if (!person || !person.active || !person.firmActive) {
      await recordFailure(key);
      return NextResponse.json({ error: WRONG }, { status: 401 });
    }

    const token = await signSession(
      { u: person.id, t: person.tenantId, e: person.sessionEpoch, x: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS },
      secret,
    );
    await touchLogin(person.id);
    const res = NextResponse.json({ ok: true, role: person.role === 'staff' ? 'guest' : 'admin' });
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_TTL_SECONDS,
    });
    return res;
  } catch (err) {
    if (err instanceof AccountError) return NextResponse.json({ error: err.message }, { status: err.status });
    console.error('[AUTH] login', err);
    return NextResponse.json({ error: 'Грешка при входа. Опитайте отново.' }, { status: 500 });
  }
}
