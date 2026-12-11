import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { currentRole } from '@/lib/auth/session';
import { loadRecipeGraph } from '@/lib/warehouse/server/recipes';
import { listCalculations, listVersions, loadRecipeJournalSources } from '@/lib/warehouse/server/recipe-versions';
import { loadNorms } from '@/lib/warehouse/server/waste-norms';
import { errorResponse } from '@/lib/warehouse/server/http';
import { flattenSnapshot, normLabel, parseSnapshot, type RecipeLine } from '@/lib/warehouse/recipes';

/**
 * GET — one structure's history: every version (with its snapshot), every saved
 * calculation and the norm-journal rows that concern it (changes of the norms it
 * uses now or used before, and manual values typed on its lines). Admin only, read only.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const validId = (id: string) => z.string().uuid().safeParse(id).success;
const forbidden = () => NextResponse.json({ error: 'Само администратор може да прави това.' }, { status: 403 });
const badRequest = () => NextResponse.json({ error: 'Невалидна заявка.' }, { status: 400 });

const normIdsOf = (lines: RecipeLine[]) =>
  lines.flatMap((l) => (l.kind === 'article' ? (l.losses ?? []).map((x) => x.normId).filter((v): v is string => Boolean(v)) : []));

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if ((await currentRole()) !== 'admin') return forbidden();
  const { id } = await params;
  if (!validId(id)) return badRequest();
  try {
    const [graph, versions, calculations, norms] = await Promise.all([loadRecipeGraph(), listVersions(id), listCalculations(id), loadNorms()]);
    if (!graph.recipes[id]) return NextResponse.json({ error: 'Структурата не е намерена.' }, { status: 404 });
    const ids = new Set<string>(normIdsOf(graph.lines[id] ?? []));
    for (const v of versions) for (const n of normIdsOf(parseSnapshot(v.snapshot).lines)) ids.add(n);
    for (const c of calculations) {
      for (const l of flattenSnapshot(c.snapshot)) for (const n of l.norms) if (n.normId) ids.add(n.normId);
    }
    const byId = new Map(norms.map((n) => [n.id, n]));
    const normHistory = (await loadRecipeJournalSources(id, [...ids])).map((h) => {
      const n = h.normId ? byId.get(h.normId) : undefined;
      return n ? { ...h, normLabel: normLabel(n) } : h;
    });
    return NextResponse.json({ versions, calculations, normHistory }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return errorResponse(err);
  }
}
