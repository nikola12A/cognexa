import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { updateWarehouse } from '@/lib/warehouse/server/repo';
import { WarehouseBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** PATCH — correct a warehouse's details. Admin only (closed to staff by the middleware). */
export const runtime = 'nodejs';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const body = await parseJson(req, WarehouseBody);
  if (body instanceof NextResponse) return body;
  try {
    await updateWarehouse(id, body);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
