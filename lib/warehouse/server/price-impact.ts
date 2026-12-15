import 'server-only';
import { getTenantId } from '@/lib/rag/tenant';
import {
  impactSummary, receiptPriceShift, recentPriceShift, recipeImpacts, type PriceChange, type RecipeImpact,
} from '../recipes/price-impact';
import { db, fail } from './repo';
import { loadDeliveryRows, loadRecipeGraph } from './recipes';

/**
 * Price consequences of deliveries — deterministic, no AI. Reads only (receipt lines, recipes,
 * article names); every query filters tenant_id. The pure rules live in recipes/price-impact.ts.
 */

export type ArticleLabel = { name: string; unit: string };

async function articleLabels(ids: readonly string[]): Promise<Record<string, ArticleLabel>> {
  if (!ids.length) return {};
  const t = await getTenantId();
  const { data, error } = await db().from('wh_articles').select('id, name, unit').eq('tenant_id', t).in('id', [...ids]);
  if (error) fail('load article labels', error);
  const out: Record<string, ArticleLabel> = {};
  for (const a of data ?? []) out[a.id] = { name: a.name, unit: a.unit };
  return out;
}

/** What ONE receipt did: article price changes and every affected recipe (nested too). */
export async function receiptImpact(receiptId: string): Promise<{
  changes: PriceChange[]; impacts: RecipeImpact[]; summary: string; articles: Record<string, ArticleLabel>;
}> {
  const [rows, graph] = await Promise.all([loadDeliveryRows(), loadRecipeGraph()]);
  const shift = receiptPriceShift(rows, receiptId);
  const changed = shift.changes.map((c) => c.articleId);
  const impacts = recipeImpacts(graph, shift.before, shift.after, changed);
  return { changes: shift.changes, impacts, summary: impactSummary(impacts), articles: await articleLabels(changed) };
}

/** Recipes whose cost moved because of a receipt entered in the last `days` days. */
export async function recentRecipeImpacts(days = 14): Promise<{
  byRecipe: Record<string, RecipeImpact>; changes: PriceChange[]; articles: Record<string, ArticleLabel>;
}> {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const [rows, graph] = await Promise.all([loadDeliveryRows(), loadRecipeGraph()]);
  const shift = recentPriceShift(rows, since);
  const changed = shift.changes.map((c) => c.articleId);
  const byRecipe: Record<string, RecipeImpact> = {};
  for (const i of recipeImpacts(graph, shift.before, shift.after, changed)) byRecipe[i.recipeId] = i;
  return { byRecipe, changes: shift.changes, articles: await articleLabels(changed) };
}
