import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { loadDeliveryPrices, loadRecipeGraph } from '@/lib/warehouse/server/recipes';
import { listVersions } from '@/lib/warehouse/server/recipe-versions';
import { loadIssuesFor } from '@/lib/warehouse/server/recipe-actuals';
import { soldQuantity } from '@/lib/warehouse/server/sales';
import { PlannedActualQuery } from '@/lib/warehouse/server/schemas';
import { errorResponse } from '@/lib/warehouse/server/http';
import { bgDate, explode, graphWithVersion, plannedVsActual, validatePeriod } from '@/lib/warehouse/recipes';

/**
 * GET ?from&to&portions&version — „Нормативно срещу действително“: the structure (the
 * current one, or a chosen version) exploded to GROSS stock quantities for `portions`,
 * against what was actually issued for those articles in the period. READ ONLY —
 * nothing is written anywhere, and issues are per article (they may include other uses).
 * Admin only.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validId = (id: string) => z.string().uuid().safeParse(id).success;
const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const badRequest = (error = 'Невалидна заявка.') => NextResponse.json({ error }, { status: 400 });

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  const sp = req.nextUrl.searchParams;
  const raw: Record<string, string> = {};
  for (const k of ['from', 'to', 'portions', 'version']) {
    const v = sp.get(k);
    if (v !== null && v !== '') raw[k] = k === 'portions' ? v.replace(',', '.') : v;
  }
  const parsed = PlannedActualQuery.safeParse(raw);
  if (!parsed.success) return badRequest('Невалидни данни — проверете периода и количеството.');
  const q = parsed.data;
  const msg = validatePeriod(q.from, q.to);
  if (msg) return NextResponse.json({ error: msg }, { status: 422 });
  try {
    let graph = await loadRecipeGraph();
    const recipe = graph.recipes[id];
    if (!recipe) return NextResponse.json({ error: 'Структурата не е намерена.' }, { status: 404 });
    let versionLabel = 'Текуща рецепта';
    if (q.version) {
      const v = (await listVersions(id)).find((x) => x.id === q.version);
      if (!v) return NextResponse.json({ error: 'Версията не е намерена.' }, { status: 404 });
      graph = graphWithVersion(graph, id, v.snapshot);
      versionLabel = `Версия ${v.versionNo} · ${bgDate(v.createdAt)}`;
    }
    let materials;
    try {
      materials = explode(graph, id, q.portions).materials;
    } catch (e) {
      return NextResponse.json({ error: (e as Error).message }, { status: 422 });
    }
    const [issues, prices] = await Promise.all([
      loadIssuesFor(materials.map((m) => m.articleId), q.from, q.to), loadDeliveryPrices(),
    ]);
    const result = plannedVsActual({ materials, issues, from: q.from, to: q.to, prices });
    // Stage 2: what was sold of this recipe through the inbox in the period — offered as the quantity.
    // A failure here must never break the report.
    const soldFromInbox = await soldQuantity(id, q.from, q.to).catch((e) => {
      console.error('[SKLAD] sold quantity', e);
      return null;
    });
    return NextResponse.json(
      { result, versionLabel, soldFromInbox, recipe: { code: graph.recipes[id].code, name: graph.recipes[id].name, unit: graph.recipes[id].unit } },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return errorResponse(err);
  }
}
