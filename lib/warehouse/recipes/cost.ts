/**
 * Cost of a structure at last delivery prices. Pure.
 * - stock line: last delivery unit price × GROSS quantity (stage 2: after waste / yield stages;
 *   a line without stages is unchanged); no delivery → no price (null), never 0 or an average;
 * - sub-structure: its own costing, scaled;
 * - service / labour / machine / extra: their own rate × quantity, never looked up in deliveries.
 * The total sums KNOWN values only and `complete` says whether anything is missing.
 * Money is not rounded here (display rounds); quantities are round6'd.
 */
import { lineQuantities } from './losses';
import { round6, scaleFactor } from './scale';
import { RecipeCycleError, type CostLine, type CostNode, type DeliveryPrice, type RecipeGraph } from './types';

export function costRecipe(
  graph: RecipeGraph, recipeId: string, desiredQty: number, prices: Record<string, DeliveryPrice>,
): CostNode {
  const onPath: string[] = [];

  const node = (id: string, qty: number): CostNode => {
    const r = graph.recipes[id];
    if (!r) throw new Error('Липсва вложена структура');
    if (onPath.includes(id)) throw new RecipeCycleError([...onPath.slice(onPath.indexOf(id)), id]);
    onPath.push(id);
    const factor = scaleFactor(r.outputQty, qty);
    const src = graph.lines[id] ?? [];
    const missing: string[] = [];
    const lines: CostLine[] = src.map((line, index) => {
      const quantity = round6(line.quantity * factor);
      if (line.kind === 'article') {
        // Scaling is linear, so scale the entered quantity first, then work out gross / net.
        const q = lineQuantities({ ...line, quantity: line.quantity * factor });
        const qty = { quantity: q.gross, net: q.net, waste: q.waste, losses: q };
        const price = Object.prototype.hasOwnProperty.call(prices, line.articleId) ? prices[line.articleId] : undefined;
        if (!price) {
          if (!missing.includes(line.articleId)) missing.push(line.articleId);
          return { index, line, ...qty, unitCost: null, total: null, missingPrice: true };
        }
        return { index, line, ...qty, unitCost: price.unitPrice, total: q.gross * price.unitPrice, price, missingPrice: false };
      }
      if (line.kind === 'recipe') {
        const child = node(line.childRecipeId, quantity);
        for (const m of child.missingArticleIds) if (!missing.includes(m)) missing.push(m);
        return { index, line, quantity, unitCost: child.perUnit, total: child.total, missingPrice: !child.complete, child };
      }
      return { index, line, quantity, unitCost: line.rate, total: quantity * line.rate, missingPrice: false };
    });
    onPath.pop();
    const total = lines.reduce((s, l) => s + (l.total ?? 0), 0);
    return {
      recipeId: id, quantity: qty, factor, lines, total, perUnit: total / qty,
      complete: lines.every((l) => !l.missingPrice), missingArticleIds: missing, empty: src.length === 0,
    };
  };

  return node(recipeId, desiredQty);
}
