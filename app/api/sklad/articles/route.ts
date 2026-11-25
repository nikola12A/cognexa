import { NextResponse, type NextRequest } from 'next/server';
import { createArticle } from '@/lib/warehouse/server/repo';
import { ArticleBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** POST — create one. Admin only (closed to guests by the middleware). */
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await parseJson(req, ArticleBody);
  if (body instanceof NextResponse) return body;
  try {
    return NextResponse.json({ id: await createArticle(body) }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
