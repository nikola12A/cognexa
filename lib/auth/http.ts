import 'server-only';
import { NextResponse } from 'next/server';
import { AccountError } from './accounts';
import { currentIdentity, type Identity } from './session';

/** The signed-in admin, or a ready 403 response. The middleware already enforces this; checked again so the rule never rests on one file. */
export async function requireAdmin(): Promise<Identity | NextResponse> {
  const me = await currentIdentity();
  if (!me || me.role !== 'admin') return NextResponse.json({ error: 'Само администратор.' }, { status: 403 });
  return me;
}

export async function requireOwner(): Promise<Identity | NextResponse> {
  const me = await currentIdentity();
  if (!me || !me.owner) return NextResponse.json({ error: 'Само собственикът на платформата.' }, { status: 403 });
  return me;
}

export function accountError(err: unknown): NextResponse {
  if (err instanceof AccountError) return NextResponse.json({ error: err.message }, { status: err.status });
  console.error('[AUTH] unexpected', err);
  return NextResponse.json({ error: 'Неочаквана грешка. Опитайте отново.' }, { status: 500 });
}
