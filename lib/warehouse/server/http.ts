import 'server-only';
import { NextResponse } from 'next/server';
import type { z } from 'zod';
import { WarehouseError } from './repo';

/** Parse JSON against a schema; a 400 with a readable message otherwise. */
export async function parseJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T> | NextResponse> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: 'Невалидни данни — проверете полетата.' }, { status: 400 });
  return parsed.data;
}

export function errorResponse(err: unknown): NextResponse {
  if (err instanceof WarehouseError) {
    const status = err.code === 'CONFLICT' ? 409 : err.code === 'NOT_FOUND' ? 404 : err.code === 'INVALID' ? 422 : 500;
    return NextResponse.json({ error: err.message }, { status });
  }
  console.error('[SKLAD] unexpected', err);
  return NextResponse.json({ error: 'Неочаквана грешка. Опитайте отново.' }, { status: 500 });
}
