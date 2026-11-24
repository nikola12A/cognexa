import { NextResponse } from 'next/server';
import { SESSION_COOKIE } from '@/lib/auth/gate';

export const runtime = 'nodejs';

/** Signs out by expiring the session cookie. Public: clearing a cookie grants nothing. */
export async function POST() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
  return res;
}
