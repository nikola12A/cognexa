import { NextResponse, type NextRequest } from 'next/server';
import { createCounterparty } from '@/lib/warehouse/server/repo';
import { CounterpartyBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** POST — create one. Admin only (closed to guests by the middleware). */
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await parseJson(req, CounterpartyBody);
  if (body instanceof NextResponse) return body;
  try {
    return NextResponse.json({ id: await createCounterparty(body) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
