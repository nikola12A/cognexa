import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { deleteIssue } from '@/lib/warehouse/server/repo';
import { errorResponse } from '@/lib/warehouse/server/http';

/** DELETE — cancel a stock issue made by mistake; the quantity returns to its batch. Admin only. */
export const runtime = 'nodejs';

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  try {
    await deleteIssue(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
