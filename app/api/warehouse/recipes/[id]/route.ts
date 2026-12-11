import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentIdentity, currentRole } from '@/lib/auth/session';
import { deleteRecipe, loadDeliveryPrices, loadRecipeGraph, saveRecipe } from '@/lib/warehouse/server/recipes';
import { loadFoodServiceProfile, loadNorms } from '@/lib/warehouse/server/waste-norms';
import { latestCalculation, loadArticleLabels, loadLatestVersions } from '@/lib/warehouse/server/recipe-versions';
import { RecipeBody } from '@/lib/warehouse/server/schemas';
import { errorResponse, parseJson } from '@/lib/warehouse/server/http';

/**
 * GET — one structure with the whole graph (for nesting and costing), the last
 * delivery prices, the firm's waste / yield norms and its „Обществено хранене“ profile,
 * plus (stage 3) article labels, the company name, every structure's latest version
 * and this structure's latest saved calculation.
 * PUT — replace header and lines and record a new version (atomically). DELETE — remove
 * it (with its versions and saved calculations), unless another structure uses it.
 * Admin only. Nothing here moves stock.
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
    const [graph, prices, norms, foodService, articles, latestVersions, latest, identity] = await Promise.all([
      loadRecipeGraph(), loadDeliveryPrices(), loadNorms(), loadFoodServiceProfile(),
      loadArticleLabels(), loadLatestVersions(), latestCalculation(id), currentIdentity(),
    ]);
    if (!graph.recipes[id]) return NextResponse.json({ error: 'Структурата не е намерена.' }, { status: 404 });
    return NextResponse.json(
      { graph, prices, norms, foodService, articles, company: identity?.tenantName ?? '', latestVersions, latestCalculation: latest },
      { headers: { 'Cache-Control': 'no-store' } },
    );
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
    const { versionNo } = await saveRecipe(id, body.recipe, body.lines, body.changeNote ?? '');
    return NextResponse.json({ ok: true, versionNo });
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
