import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { deleteRecipe, loadDeliveryPrices, loadRecipeGraph, saveRecipe } from '@/lib/warehouse/server/recipes';
import { RecipeBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — one structure with the whole graph (for nesting and costing) and the last
 * delivery prices. PUT — replace header and lines (atomically). DELETE — remove it,
 * unless another structure uses it. Admin only. Nothing here moves stock.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validId = (id: string) => z.string().uuid().safeParse(id).success;
const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const badRequest = () => NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  try {
    const [graph, prices] = await Promise.all([loadRecipeGraph(), loadDeliveryPrices()]);
    if (!graph.recipes[id]) return NextResponse.json({ error: 'Структурата не е намерена.' }, { status: 404 });
    return NextResponse.json({ graph, prices }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  const body = await parseJson(req, RecipeBody);
  if (body instanceof NextResponse) return body;
  try {
    await saveRecipe(id, body.recipe, body.lines);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  try {
    await deleteRecipe(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse(err);
  }
}
