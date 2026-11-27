import { NextResponse, type NextRequest } from 'next/server';
import { createIssues, syncLowStockRequests } from '@/lib/warehouse/server/repo';
import { IssuesBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/** POST — record stock leaving (FEFO allocation is done by the client and re-checked by constraints). Admin only. */
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const body = await parseJson(req, IssuesBody);
  if (body instanceof NextResponse) return body;
  try {
    await createIssues(body.rows);
    // Stock just went down: anything now below its minimum files a request for the admin.
    await syncLowStockRequests();
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
