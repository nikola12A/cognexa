import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { updateArticle, syncLowStockRequests } from '@/lib/warehouse/server/repo';
import { ArticleBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** PATCH — correct an article (a changed minimum may file an automatic request). Admin only (closed to staff by the middleware). */
export const runtime = 'nodejs';

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });
  const body = await parseJson(req, ArticleBody);
  if (body instanceof NextResponse) return body;
  try {
    await updateArticle(id, body);
    await syncLowStockRequests();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
