/**
 * Module 2, stage 3 — the six reports („справки“): technological card, calculation
 * card, gross / net / waste, norms used with sources, planned vs actual, change
 * journal. Pure. No I/O, no imports outside this folder: runs in the browser AND
 * in node --test.
 *
 * Every report is one ReportTable: the same object is shown on screen, printed
 * (A4) and exported to CSV, so the three can never disagree. Numbers stay numbers
 * (the screen formats them, CSV writes a decimal comma). Money is EUR without VAT.
 * No report creates any stock movement.
 */
import type { PvaResult } from './actual';
import { flattenSnapshot, type ArticleLabel, type CalculationSnapshot, type SavedCalculation, type SnapLine } from './calculation';
import { costRecipe } from './cost';
import { toCsv } from './csv';
import { BASIS_LABELS, QTY_MODE_LABELS, STAGE_LABELS, type LineLoss } from './losses';
import { lossText, NORM_FIELD_LABELS, NORM_SOURCE_LABELS, type WasteNorm } from './norms';
import { formatQty6 } from './scale';
import { KIND_LABELS, type DeliveryPrice, type RecipeGraph, type RecipeLine } from './types';
import { diffVersions, type RecipeVersion, type VersionRef } from './versions';

export type ReportKey = 'tech-card' | 'calc-card' | 'losses' | 'norms' | 'planned-actual' | 'journal';
export type ReportCell = string | number | null;
export type ReportColumn = { label: string; numeric?: boolean; decimals?: number; money?: boolean };
export type ReportTable = {
  key: ReportKey; title: string; subtitle: string; columns: ReportColumn[];
  rows: ReportCell[][]; footer: ReportCell[][]; notes: string[];
};

export const REPORT_TITLES: Record<ReportKey, string> = {
  'tech-card': 'Технологична карта',
  'calc-card': 'Калкулационна карта',
  losses: 'Брутно / нетно / фира',
  norms: 'Използвани норми и източници',
  'planned-actual': 'Нормативно срещу действително',
  journal: 'Журнал на промените',
};

/* ------------------------------------------------------------------ formatting helpers */

/** 'YYYY-MM-DD…' → 'DD.MM.YYYY' (date part only, no time-zone shift). */
export function bgDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** An ISO timestamp → 'DD.MM.YYYY ЧЧ:ММ' in Sofia time. */
export function bgDateTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Sofia', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d);
  const p = (t: string) => parts.find((x) => x.type === t)?.value ?? '';
  return `${p('day')}.${p('month')}.${p('year')} ${p('hour') === '24' ? '00' : p('hour')}:${p('minute')}`;
}

/** 12.5 → '12,50 €' (no grouping, so it reads the same on screen, print and in text). */
export function moneyText(x: number): string {
  return `${(Math.round(x * 100) / 100).toFixed(2).replace('.', ',')} €`;
}

const stagesText = (losses: readonly Pick<LineLoss, 'stage' | 'basis' | 'percent'>[] | undefined) =>
  (losses ?? []).map((x) => `${STAGE_LABELS[x.stage] ?? x.stage} ${lossText(x)}`).join(' → ');

const articleText = (a: ArticleLabel | undefined, id: string) => (a ? `${a.name} (${a.code})` : `Непознат артикул`) || id;

function lineLabel(l: RecipeLine, graph: RecipeGraph, articles: Record<string, ArticleLabel>): { label: string; unit: string } {
  if (l.kind === 'article') return { label: articleText(articles[l.articleId], l.articleId), unit: articles[l.articleId]?.unit ?? '' };
  if (l.kind === 'recipe') {
    const r = graph.recipes[l.childRecipeId];
    return { label: r ? `${r.name} (${r.code})` : 'Липсваща структура', unit: r?.unit ?? '' };
  }
  return { label: l.name, unit: l.unit };
}

/* ------------------------------------------------------------------ 1. technological card */

export function techCardReport(
  graph: RecipeGraph, recipeId: string, qty: number, articles: Record<string, ArticleLabel>, version?: VersionRef,
): ReportTable {
  const r = graph.recipes[recipeId];
  const node = costRecipe(graph, recipeId, qty, {});
  const rows: ReportCell[][] = node.lines.map((cl, i) => {
    const { label, unit } = lineLabel(cl.line, graph, articles);
    const isArticle = cl.line.kind === 'article';
    return [
      i + 1, KIND_LABELS[cl.line.kind], label, unit, cl.quantity,
      isArticle ? (cl.net ?? cl.quantity) : null,
      isArticle ? QTY_MODE_LABELS[(cl.line as Extract<RecipeLine, { kind: 'article' }>).qtyMode ?? 'gross'] : '',
      isArticle ? stagesText((cl.line as Extract<RecipeLine, { kind: 'article' }>).losses) || 'без фира' : '',
      cl.line.note || '',
    ];
  });
  const notes = [`Добив: ${formatQty6(r.outputQty)} ${r.unit}`, `Статус: ${r.status}`];
  if (r.description) notes.push(`Описание: ${r.description}`);
  if (r.category) notes.push(`Категория: ${r.category}`);
  notes.push('Брутното количество е това, което се влага/изписва; нетното — след обработка.');
  return {
    key: 'tech-card', title: REPORT_TITLES['tech-card'],
    subtitle: `${r.code} · ${r.name} · за ${formatQty6(qty)} ${r.unit}${version ? ` · в.${version.versionNo}` : ''}`,
    columns: [
      { label: '№', numeric: true, decimals: 0 }, { label: 'Вид' }, { label: 'Компонент' }, { label: 'Мярка' },
      { label: 'Количество (брутно)', numeric: true }, { label: 'Количество (нетно)', numeric: true },
      { label: 'Въведено като' }, { label: 'Етапи на обработка' }, { label: 'Бележка' },
    ],
    rows, footer: [], notes,
  };
}

/* ------------------------------------------------------------------ 2. calculation card */

export function priceSourceText(l: Pick<SnapLine, 'kind' | 'price' | 'missingPrice' | 'child'>): string {
  if (l.kind === 'article') {
    if (!l.price) return 'липсва цена';
    const p = l.price;
    return [p.docNumber ? `№ ${p.docNumber}` : '', bgDate(p.docDate), p.supplierName, 'без ДДС'].filter(Boolean).join(' · ');
  }
  if (l.kind === 'recipe') return l.missingPrice ? 'вложена структура · непълна' : 'вложена структура';
  return 'собствена ставка · без ДДС';
}

export function calcCardReport(
  snapshot: CalculationSnapshot, meta: { recipeCode: string; recipeName: string; savedAt?: string; savedBy?: string },
): ReportTable {
  const rows: ReportCell[][] = flattenSnapshot(snapshot).map((l) => [
    `${'  '.repeat(l.depth)}${l.label}${l.code && l.kind === 'article' ? ` (${l.code})` : ''}`,
    KIND_LABELS[l.kind],
    l.unit,
    l.quantity,
    l.kind === 'article' || l.kind === 'recipe' ? l.unitCost : l.rate,
    l.total,
    priceSourceText(l),
    l.norms.map((x) => `${STAGE_LABELS[x.stage] ?? x.stage} ${lossText(x)} · ${x.source === 'manual' ? 'ръчно въведена' : x.normLabel}`).join('; '),
  ]);
  const root = snapshot.root;
  const sub = [
    `${meta.recipeCode} · ${meta.recipeName}`,
    root.versionNo !== null ? `в.${root.versionNo}` : 'текущо състояние',
    `за ${formatQty6(snapshot.targetQty)} ${root.unit}`,
  ];
  if (meta.savedAt) sub.push(`записана ${bgDateTime(meta.savedAt)}${meta.savedBy ? ` от ${meta.savedBy}` : ''}`);
  const notes: string[] = [];
  if (!snapshot.complete) {
    const names = snapshot.missingArticles.map((m) => (m.code ? `${m.name} (${m.code})` : m.name)).join(', ');
    notes.push(`Непълна калкулация — липсват цени за: ${names || 'някои артикули'}. Сумата включва само известните цени.`);
  }
  if (snapshot.nestedVersions.length) {
    notes.push(`Вложени структури: ${snapshot.nestedVersions.map((v) => `${v.name} (${v.code})${v.versionNo !== null ? ` в.${v.versionNo}` : ''}`).join(', ')}`);
  }
  notes.push('Цените са по последна доставка, без ДДС.');
  return {
    key: 'calc-card', title: REPORT_TITLES['calc-card'], subtitle: sub.join(' · '),
    columns: [
      { label: 'Компонент' }, { label: 'Вид' }, { label: 'Мярка' }, { label: 'Количество (брутно)', numeric: true },
      { label: 'Ед. цена/ставка, €', numeric: true, money: true, decimals: 4 }, { label: 'Стойност, €', numeric: true, money: true },
      { label: 'Източник на цената' }, { label: 'Норми' },
    ],
    rows,
    footer: [
      ['Общо', '', '', null, null, snapshot.total, '', ''],
      [`За единица (${root.unit})`, '', '', null, null, snapshot.perUnit, '', ''],
    ],
    notes,
  };
}

/* ------------------------------------------------------------------ 3. gross / net / waste */

export function lossReport(
  graph: RecipeGraph, recipeId: string, qty: number, prices: Record<string, DeliveryPrice>, articles: Record<string, ArticleLabel>,
): ReportTable {
  const r = graph.recipes[recipeId];
  const node = costRecipe(graph, recipeId, qty, prices);
  const rows: ReportCell[][] = [];
  let wasteValue = 0;
  for (const cl of node.lines) {
    if (cl.line.kind !== 'article') continue;
    const line = cl.line;
    const a = articles[line.articleId];
    const gross = cl.quantity;
    const net = cl.net ?? gross;
    const waste = cl.waste ?? 0;
    const price = cl.price?.unitPrice ?? null;
    const wv = price !== null ? waste * price : null;
    if (wv !== null) wasteValue += wv;
    rows.push([
      articleText(a, line.articleId), a?.unit ?? '', QTY_MODE_LABELS[line.qtyMode ?? 'gross'],
      gross, net, waste, stagesText(line.losses) || 'без фира', cl.total, wv,
    ]);
  }
  return {
    key: 'losses', title: REPORT_TITLES.losses,
    subtitle: `${r.code} · ${r.name} · за ${formatQty6(qty)} ${r.unit}`,
    columns: [
      { label: 'Артикул' }, { label: 'Мярка' }, { label: 'Режим' }, { label: 'Брутно', numeric: true },
      { label: 'Нетно', numeric: true }, { label: 'Фира (− = привес)', numeric: true }, { label: 'Етапи' },
      { label: 'Стойност (брутно), €', numeric: true, money: true }, { label: 'Стойност на фирата, €', numeric: true, money: true },
    ],
    rows,
    footer: rows.length ? [['Общо', '', '', null, null, null, '', null, wasteValue]] : [],
    notes: [
      rows.length ? 'Стойностите са по последна доставка, без ДДС; „липсва цена“ = празно.' : 'Няма складови артикули в структурата.',
      'Нормативната фира не създава складово движение и не намалява наличността.',
    ],
  };
}

/* ------------------------------------------------------------------ 4. norms used */

export function normsUsedReport(
  lines: readonly RecipeLine[], norms: readonly WasteNorm[], articles: Record<string, ArticleLabel>, title?: { code: string; name: string },
): ReportTable {
  const byId = new Map(norms.map((n) => [n.id, n]));
  const seen = new Map<string, ReportCell[]>();
  const order: string[] = [];
  for (const line of lines) {
    if (line.kind !== 'article') continue;
    const art = articleText(articles[line.articleId], line.articleId);
    for (const l of line.losses ?? []) {
      const key = l.source === 'manual' || !l.normId ? `manual|${line.articleId}|${l.stage}` : l.normId;
      const existing = seen.get(key);
      if (existing) {
        existing[1] = `${existing[1]}, ${art}`;
        continue;
      }
      const n = l.normId ? byId.get(l.normId) : undefined;
      const manual = l.source === 'manual';
      const status = manual
        ? ['ръчно въведена', l.manualBy, l.manualAt ? bgDate(l.manualAt) : ''].filter(Boolean).join(' · ')
        : n ? n.status : 'няма я вече в справочника';
      seen.set(key, [
        STAGE_LABELS[l.stage] ?? l.stage, art, Number(l.percent), BASIS_LABELS[l.basis] ?? l.basis,
        manual ? 'Ръчно въведена' : n ? NORM_SOURCE_LABELS[n.sourceType] : l.normLabel,
        n?.docName ?? '', n?.publisher ?? '', n?.docVersion ?? '', status,
      ]);
      order.push(key);
    }
  }
  const rows = order.map((k) => seen.get(k) as ReportCell[]);
  return {
    key: 'norms', title: REPORT_TITLES.norms, subtitle: title ? `${title.code} · ${title.name}` : '',
    columns: [
      { label: 'Етап' }, { label: 'Артикул (редове)' }, { label: '%', numeric: true, decimals: 4 }, { label: 'Основа' },
      { label: 'Източник' }, { label: 'Документ' }, { label: 'Издател' }, { label: 'Година/версия' }, { label: 'Текущ статус' },
    ],
    rows, footer: [],
    notes: [rows.length ? '% и основа са тези, записани в рецептата; статусът е текущият в справочника.' : 'Няма приложени норми.'],
  };
}

/* ------------------------------------------------------------------ 5. planned vs actual */

export const PVA_NOTE = 'Действително изписаното може да включва и други употреби на артикула (продажба като стока, брак, вътрешна употреба, трансфер). Справката само сравнява — не изписва нищо от склада.';

export function plannedActualReport(
  result: PvaResult, articles: Record<string, ArticleLabel>,
  meta: { recipeCode?: string; recipeName?: string; from: string; to: string; portions: number; unit: string; versionLabel: string },
): ReportTable {
  const rows: ReportCell[][] = result.rows.map((r) => [
    articleText(articles[r.articleId], r.articleId), articles[r.articleId]?.unit ?? '',
    r.normative, r.actual, r.diff, r.diffPct, r.normativeValue, r.actualValue, r.diffValue,
  ]);
  const notes = [PVA_NOTE];
  if (result.missingPriceArticleIds.length) {
    notes.push(`Липсва цена за: ${result.missingPriceArticleIds.map((id) => articleText(articles[id], id)).join(', ')} — стойността им не е включена в сумите.`);
  }
  notes.push('Нормативното количество е брутното (с фирите), по последна доставна цена без ДДС.');
  return {
    key: 'planned-actual', title: REPORT_TITLES['planned-actual'],
    subtitle: [
      meta.recipeCode && meta.recipeName ? `${meta.recipeCode} · ${meta.recipeName}` : '',
      `${bgDate(meta.from)} – ${bgDate(meta.to)}`, `${formatQty6(meta.portions)} ${meta.unit}`, meta.versionLabel,
    ].filter(Boolean).join(' · '),
    columns: [
      { label: 'Артикул' }, { label: 'Мярка' }, { label: 'Нормативно', numeric: true }, { label: 'Действително', numeric: true },
      { label: 'Разлика', numeric: true }, { label: 'Разлика %', numeric: true, decimals: 2 },
      { label: 'Стойност (норм.), €', numeric: true, money: true }, { label: 'Стойност (дейст.), €', numeric: true, money: true },
      { label: 'Разлика (стойност), €', numeric: true, money: true },
    ],
    rows,
    footer: [['Общо', '', null, null, null, null, result.totals.normativeValue, result.totals.actualValue, result.totals.diffValue]],
    notes,
  };
}

/* ------------------------------------------------------------------ 6. change journal */

export type JournalEntry = { at: string; who: string; kind: 'version' | 'norm' | 'override' | 'calculation'; what: string; details: string };

export type NormHistoryRow = {
  normId: string | null; action: string; field: string; oldValue: string; newValue: string;
  changedByName: string; changedAt: string; normLabel?: string;
};

export const JOURNAL_KIND_LABELS: Record<JournalEntry['kind'], string> = {
  version: 'Версия', norm: 'Норма', override: 'Ръчна стойност', calculation: 'Калкулация',
};

export function buildJournal(input: {
  versions: RecipeVersion[]; normHistory: NormHistoryRow[]; calculations: SavedCalculation[];
  labelOf: (l: RecipeLine) => string;
}): JournalEntry[] {
  const out: JournalEntry[] = [];
  const versions = [...input.versions].sort((a, b) => a.versionNo - b.versionNo);
  versions.forEach((v, i) => {
    let details: string;
    if (i === 0 || versions[i - 1].versionNo !== v.versionNo - 1) {
      details = i === 0 ? 'Първа версия' : 'Версия (предишната не е налична)';
    } else {
      const d = diffVersions(versions[i - 1].snapshot, v.snapshot, input.labelOf);
      const add = d.lines.filter((x) => x.type === 'added').length;
      const rem = d.lines.filter((x) => x.type === 'removed').length;
      const chg = d.lines.filter((x) => x.type === 'changed').length;
      details = d.empty ? 'Без промени в съдържанието' : `+${add} / −${rem} / ~${chg} реда`;
      if (d.header.length) details += ` · данни: ${d.header.map((h) => h.label).join(', ')}`;
    }
    out.push({ at: v.createdAt, who: v.createdByName, kind: 'version', what: `Версия ${v.versionNo}${v.changeNote ? ` — ${v.changeNote}` : ''}`, details });
  });
  for (const h of input.normHistory) {
    if (h.action === 'line_override') {
      out.push({ at: h.changedAt, who: h.changedByName, kind: 'override', what: 'Ръчна стойност на ред', details: `${h.field}: ${h.oldValue || '—'} → ${h.newValue}` });
      continue;
    }
    const what = h.normLabel ? `Норма: ${h.normLabel}` : 'Норма';
    const details = h.action === 'create'
      ? `Създадена: ${h.newValue}`
      : `${NORM_FIELD_LABELS[h.field] ?? h.field}: ${h.oldValue || '—'} → ${h.newValue || '—'}`;
    out.push({ at: h.changedAt, who: h.changedByName, kind: 'norm', what, details });
  }
  for (const c of input.calculations) {
    out.push({
      at: c.createdAt, who: c.createdByName, kind: 'calculation', what: `Калкулация · в.${c.versionNo}`,
      details: `Записана калкулация: ${moneyText(c.total)} за ${formatQty6(c.targetQty)} ${c.snapshot?.root?.unit ?? ''}`.trim()
        + (c.complete ? '' : ' (непълна)') + (c.note ? ` · ${c.note}` : ''),
    });
  }
  const t = (s: string) => {
    const x = Date.parse(s);
    return Number.isNaN(x) ? 0 : x;
  };
  return out.sort((a, b) => t(b.at) - t(a.at));
}

export function journalReport(entries: JournalEntry[], title?: { code: string; name: string }): ReportTable {
  return {
    key: 'journal', title: REPORT_TITLES.journal, subtitle: title ? `${title.code} · ${title.name}` : '',
    columns: [{ label: 'Дата и час' }, { label: 'Кой' }, { label: 'Вид' }, { label: 'Какво' }, { label: 'Подробности' }],
    rows: entries.map((e) => [bgDateTime(e.at), e.who || '—', JOURNAL_KIND_LABELS[e.kind], e.what, e.details]),
    footer: [],
    notes: [entries.length ? 'Най-новото е най-отгоре. Записаните версии и калкулации не могат да се променят.' : 'Няма записи.'],
  };
}

/* ------------------------------------------------------------------ CSV */

export function reportToCsv(t: ReportTable): string {
  return toCsv(t.columns.map((c) => c.label), [...t.rows, ...t.footer]);
}
