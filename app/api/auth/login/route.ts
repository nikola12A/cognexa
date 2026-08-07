import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { SESSION_COOKIE, sessionToken, timingSafeEqual } from '@/lib/auth/gate';

export const runtime = 'nodejs';

const LoginBody = z.object({ password: z.string().min(1) });

const WRONG_PASSWORD = 'Грешна парола / Wrong password';

export async function POST(req: NextRequest) {
  const configured = process.env.APP_PASSWORD;
  if (!configured) {
    return NextResponse.json({ error: 'Server is not configured.' }, { status: 500 });
  }

  let parsed: z.infer<typeof LoginBody>;
  try {
    parsed = LoginBody.parse(await req.json());
  } catch {
    // Never echo the submitted value back.
    return NextResponse.json({ error: WRONG_PASSWORD }, { status: 401 });
  }

  const presented = await sessionToken(parsed.password);
  const expected = await sessionToken(configured);

  if (!timingSafeEqual(presented, expected)) {
    return NextResponse.json({ error: WRONG_PASSWORD }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, expected, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
