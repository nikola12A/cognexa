import { NextResponse, type NextRequest } from 'next/server';
import { currentRole } from '@/lib/auth/session';
import { loadRecipeGraph, saveRecipe } from '@/lib/warehouse/server/recipes';
import { RecipeBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — every structure of the firm (the graph: headers + ordered lines).
 * POST — create a structure (and its version 1). Admin only: costing shows purchase prices.
 * Saving a structure moves no stock.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });

export async function GET() {
  if ((await currentRole()) !== 'admin') return forbidden();
  try {
    const graph = await loadRecipeGraph();
    return NextResponse.json({ graph }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const body = await parseJson(req, RecipeBody);
  if (body instanceof NextResponse) return body;
  try {
    const { id, versionNo } = await saveRecipe(null, body.recipe, body.lines, body.changeNote ?? '');
    return NextResponse.json({ id, versionNo }, { status: 201 });
  } catch (err) {
    return errorResponse(err);
  }
}
