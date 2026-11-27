import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { deleteReceipt, syncLowStockRequests, updateReceipt } from '@/lib/warehouse/server/repo';
import { ReceiptUpdateBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * PUT — correct a receiving document (header and lines, atomically).
 * DELETE — remove one entered by mistake, with its lines and original file.
 * Stock is derived from the lines, so it follows either change. Admin only.
 */
export const runtime = 'nodejs';

const validId = (id: string) => z.string().uuid().safeParse(id).success;

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const body = await parseJson(req, ReceiptUpdateBody);
  if (body instanceof NextResponse) return body;
  try {
    await updateReceipt(id, body);
    await syncLowStockRequests();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!validId(id)) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  try {
    await deleteReceipt(id);
    await syncLowStockRequests();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
