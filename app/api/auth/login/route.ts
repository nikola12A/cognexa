import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { SESSION_COOKIE } from '@/lib/auth/gate';
import { roleForPassword, roleToken } from '@/lib/auth/roles';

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

  // One password field for both roles: the password itself decides the role.
  // Admin is checked first; the same wrong-password message either way, so the
  // response never reveals whether a guest password exists.
  const guest = process.env.GUEST_PASSWORD;
  const role = await roleForPassword(parsed.password, { admin: configured, guest });
  if (!role) {
    return NextResponse.json({ error: WRONG_PASSWORD }, { status: 401 });
  }

  const token = await roleToken(role, role === 'admin' ? configured : (guest as string));
  const res = NextResponse.json({ ok: true, role });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
