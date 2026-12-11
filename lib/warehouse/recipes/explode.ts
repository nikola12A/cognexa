/** Explosion: a structure broken down to the primary stock materials it needs. Reference only — moves no stock. Pure. */
import { grossQuantity } from './losses';
import { round6, scaleFactor } from './scale';
import { isNonStock, RecipeCycleError, type Explosion, type NonStockKind, type RecipeGraph } from './types';

export function explode(graph: RecipeGraph, recipeId: string, desiredQty: number): Explosion {
  const materials = new Map<string, number>();
  const resources = new Map<string, { kind: NonStockKind; name: string; unit: string; rate: number; quantity: number }>();
  const onPath: string[] = [];

  const walk = (id: string, qty: number) => {
    const r = graph.recipes[id];
    if (!r) throw new Error('Липсва вложена структура');
    if (onPath.includes(id)) throw new RecipeCycleError([...onPath.slice(onPath.indexOf(id)), id]);
    onPath.push(id);
    const factor = scaleFactor(r.outputQty, qty);
    for (const line of graph.lines[id] ?? []) {
      const q = line.quantity * factor;
      // Stock materials at the GROSS quantity (what must be bought / issued); no stages = unchanged.
      if (line.kind === 'article') materials.set(line.articleId, (materials.get(line.articleId) ?? 0) + grossQuantity({ ...line, quantity: q }));
      else if (line.kind === 'recipe') walk(line.childRecipeId, q);
      else if (isNonStock(line)) {
        const key = JSON.stringify([line.kind, line.name, line.unit, line.rate]);
        const cur = resources.get(key);
        if (cur) cur.quantity += q;
        else resources.set(key, { kind: line.kind, name: line.name, unit: line.unit, rate: line.rate, quantity: q });
      }
    }
    onPath.pop();
  };

  walk(recipeId, desiredQty);
  return {
    materials: [...materials].map(([articleId, quantity]) => ({ articleId, quantity: round6(quantity) })),
    resources: [...resources.values()].map((x) => ({ ...x, quantity: round6(x.quantity) })),
  };
}
