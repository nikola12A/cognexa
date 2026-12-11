/** Cyclic nesting: a structure may never contain itself, directly or through another one. Pure. */
import type { RecipeGraph, RecipeLine } from './types';

export function childRecipeIds(lines: readonly RecipeLine[]): string[] {
  const out: string[] = [];
  for (const l of lines) if (l.kind === 'recipe' && !out.includes(l.childRecipeId)) out.push(l.childRecipeId);
  return out;
}

/**
 * If `recipeId` were saved with `proposedLines`, would it contain itself?
 * Returns the path recipeId → … → recipeId, or null. Iterative DFS (no recursion
 * depth limit), visited set so diamonds and shared sub-structures are cheap.
 */
export function findCyclePath(graph: RecipeGraph, recipeId: string, proposedLines: readonly RecipeLine[]): string[] | null {
  const childrenOf = (id: string) => childRecipeIds(id === recipeId ? proposedLines : graph.lines[id] ?? []);
  const visited = new Set<string>();
  const parent = new Map<string, string>();
  const stack: string[] = [];
  for (const c of childrenOf(recipeId)) {
    if (c === recipeId) return [recipeId, recipeId];
    if (!visited.has(c)) { visited.add(c); parent.set(c, recipeId); stack.push(c); }
  }
  while (stack.length) {
    const id = stack.pop() as string;
    for (const c of childrenOf(id)) {
      if (c === recipeId) {
        const path = [recipeId];
        for (let x: string | undefined = id; x !== undefined && x !== recipeId; x = parent.get(x)) path.push(x);
        // path is [recipeId, id, …, firstChild] — reverse the tail to read top-down.
        return [recipeId, ...path.slice(1).reverse(), recipeId];
      }
      if (!visited.has(c)) { visited.add(c); parent.set(c, id); stack.push(c); }
    }
  }
  return null;
}

export function cycleMessage(path: readonly string[], graph: RecipeGraph): string {
  const label = (id: string) => {
    const r = graph.recipes[id];
    return r ? `${r.name} (${r.code})` : id;
  };
  return `Циклично влагане: ${path.map(label).join(' → ')}. Структура не може да съдържа себе си — нито пряко, нито чрез друга структура.`;
}

/** Every structure that may safely be nested in `recipeId`: not itself, and none that already contains it. Sorted by code. */
export function allowedChildRecipes(graph: RecipeGraph, recipeId: string): string[] {
  // Reverse edges: child → parents. Everything reachable upward from recipeId contains it.
  const parents = new Map<string, string[]>();
  for (const [pid, lines] of Object.entries(graph.lines)) {
    for (const c of childRecipeIds(lines)) {
      const list = parents.get(c) ?? [];
      list.push(pid);
      parents.set(c, list);
    }
  }
  const blocked = new Set<string>([recipeId]);
  const stack = [recipeId];
  while (stack.length) {
    const id = stack.pop() as string;
    for (const p of parents.get(id) ?? []) if (!blocked.has(p)) { blocked.add(p); stack.push(p); }
  }
  return Object.values(graph.recipes)
    .filter((r) => !blocked.has(r.id))
    .sort((a, b) => a.code.localeCompare(b.code, 'bg') || a.id.localeCompare(b.id))
    .map((r) => r.id);
}
