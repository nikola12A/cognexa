import { lexicalSplit } from '../../rag/text/lexical';
import { computeBatches, daysUntil, expiryState, stockByArticle, stockLevel } from '../stock';
import { invoiceTotals } from '../types';
import type { Article, Company, Counterparty, Invoice, StockIssue, Warehouse } from '../types';

/**
 * The warehouse, answered as data for the chat model. Pure: every function takes the
 * loaded state and a date and returns plain JSON — no database, no model, no network —
 * so what the AI is told can be unit-tested exactly.
 *
 * Every number the chat may state about the warehouse comes from here. The engine is
 * the same one the screens use (`../stock`), so the chat and „Наличности" cannot
 * disagree. Ids never leave this module: the model sees codes, names and numbers.
 */

export type WarehouseSnapshot = {
  companies: Company[];
  warehouses: Warehouse[];
  counterparties: Counterparty[];
  articles: Article[];
  invoices: Invoice[];
  issues: StockIssue[];
};

/** At most this many rows per answer, so one broad question cannot flood the prompt. */
export const MAX_ROWS = 40;

const round = (n: number) => Math.round(n * 1000) / 1000;
const money = (n: number) => Math.round(n * 100) / 100;

/* ------------------------------------------------------------- matching */

/** Words that carry no meaning for matching a warehouse record. */
const NOISE = new Set([
  'оод', 'еоод', 'ад', 'ет', 'ltd', 'the', 'and', 'for', 'на', 'за', 'от', 'по', 'със', 'във',
  'колко', 'какво', 'кои', 'кой', 'коя', 'кое', 'има', 'имаме', 'ние', 'нас', 'how', 'many', 'much', 'what', 'which',
]);

/** Lowercased word tokens, noise dropped. Short codes and numbers are kept. */
export function tokens(s: string): string[] {
  return lexicalSplit(s).filter((t) => !NOISE.has(t) && (t.length >= 3 || /\d/.test(t)));
}

/**
 * Bulgarian has no stemmer here, so two words match when one is a prefix of the other
 * (мляко / млякото) or they share a 5-letter stem (доставчик / доставки). Numbers and
 * codes must match exactly or as a prefix of at least 4 characters.
 */
export function wordsMatch(a: string, b: string): boolean {
  if (a === b) return true;
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (/\d/.test(short)) return short.length >= 4 && long.startsWith(short);
  if (short.length >= 4 && long.startsWith(short)) return true;
  return short.length >= 5 && long.slice(0, 5) === short.slice(0, 5);
}

/** Does `haystack` contain every word of `query` (in any order, any word form)? */
export function matchesAll(query: string, haystack: string): boolean {
  const q = tokens(query);
  if (!q.length) return true;
  const h = tokens(haystack);
  return q.every((w) => h.some((x) => wordsMatch(w, x)));
}

/** How many words of `query` occur in `haystack` — for ranking a loose search. */
function score(query: string, haystack: string): number {
  const h = tokens(haystack);
  return tokens(query).filter((w) => h.some((x) => wordsMatch(w, x))).length;
}

/**
 * A strict match first; when nothing matches every word, the records matching the most
 * words. A search for „кисело мляко Балкан" then still finds the yoghurt even though
 * the supplier's name is not part of the article record.
 */
function search<T>(rows: T[], query: string | undefined, text: (r: T) => string): T[] {
  if (!query || !tokens(query).length) return rows;
  const strict = rows.filter((r) => matchesAll(query, text(r)));
  if (strict.length) return strict;
  const scored = rows.map((r) => ({ r, s: score(query, text(r)) })).filter((x) => x.s > 0);
  const best = Math.max(0, ...scored.map((x) => x.s));
  return scored.filter((x) => x.s === best).map((x) => x.r);
}

/* --------------------------------------------------------------- router */

/** Word stems that mean the question is about the warehouse, in Bulgarian and English. */
const TOPIC_STEMS = [
  'склад', 'налич', 'партид', 'годно', 'годен', 'годни', 'изтич', 'изтек', 'доставк', 'доставч', 'доставя',
  'доставен', 'фактур', 'разписк', 'артикул', 'стока', 'стоки', 'стоката', 'изпис', 'продаде', 'продаж',
  'брак', 'минимал', 'неплат', 'платен', 'платена', 'падеж', 'дълж', 'фирма', 'фирми', 'контрагент', 'булстат',
  'баркод', 'цена', 'цени', 'струва', 'стойност', 'количеств', 'бройк', 'килограм', 'кашон', 'палет', 'поръч', 'зареж',
  'stock', 'warehouse', 'inventory', 'batch', 'expir', 'deliver', 'supplier', 'invoice', 'article', 'product', 'barcode',
  'quantity', 'unpaid', 'price', 'cost',
];
const TOPIC_EXACT = new Set(['еик', 'ддс', 'iban', 'бр', 'кг']);

/**
 * Is this question (possibly) about the warehouse? Deliberately generous: a false yes
 * costs one model call that finds nothing and refuses, while a false no refuses a
 * question the warehouse could have answered. A question that is plainly about
 * neither the documents nor the warehouse still never reaches the model.
 */
export function isWarehouseQuestion(question: string, s: WarehouseSnapshot): boolean {
  const words = lexicalSplit(question);
  if (words.some((w) => TOPIC_EXACT.has(w) || TOPIC_STEMS.some((stem) => w.startsWith(stem)))) return true;
  const q = tokens(question);
  if (!q.length) return false;
  const names = [
    ...s.articles.flatMap((a) => [a.name, a.code, a.barcode, a.category]),
    ...s.counterparties.flatMap((c) => [c.name, c.eik]),
    ...s.warehouses.flatMap((w) => [w.code, w.name]),
    ...s.companies.flatMap((c) => [c.name, c.eik]),
    ...s.invoices.map((i) => i.number),
  ];
  const vocab = new Set(names.flatMap(tokens));
  return q.some((w) => [...vocab].some((v) => wordsMatch(w, v)));
}

/* ---------------------------------------------------------------- tools */

function warehouseFilter(s: WarehouseSnapshot, warehouse?: string): Warehouse[] {
  if (!warehouse?.trim()) return s.warehouses;
  return search(s.warehouses, warehouse, (w) => `${w.code} ${w.name} ${w.kind} ${w.address}`);
}

const truncate = <T>(rows: T[]) => ({ rows: rows.slice(0, MAX_ROWS), truncated: rows.length > MAX_ROWS, total: rows.length });

function batchView(b: { batch: string; expiryDate: string; available: number; supplierId: string; receivedDate: string }, s: WarehouseSnapshot, today: Date) {
  return {
    batch: b.batch || '(без партида)',
    available: round(b.available),
    expiryDate: b.expiryDate || null,
    daysToExpiry: b.expiryDate ? daysUntil(b.expiryDate, today) : null,
    expiryStatus: ({ expired: 'изтекъл', week: 'до 7 дни', month: 'до 30 дни', ok: 'в срок', none: 'без срок' } as const)[expiryState(b.expiryDate, today)],
    supplier: s.counterparties.find((c) => c.id === b.supplierId)?.name ?? null,
    receivedDate: b.receivedDate || null,
  };
}

const LEVEL_BG = { negative: 'отрицателна', out: 'изчерпан', low: 'под минимума', ok: 'достатъчна' } as const;

/** Наличности: per article and warehouse — sellable, expired, minimum, batches. */
export function stockQuery(
  s: WarehouseSnapshot,
  input: { search?: string; warehouse?: string; onlyBelowMinimum?: boolean },
  today = new Date(),
) {
  const whs = warehouseFilter(s, input.warehouse);
  const articles = search(s.articles, input.search, (a) => `${a.code} ${a.barcode} ${a.name} ${a.category} ${a.storage}`);
  const rows = [];
  for (const w of whs) {
    const stock = stockByArticle(computeBatches(s.invoices, s.issues, w.id), today);
    for (const a of articles) {
      const st = stock.get(a.id);
      const total = st?.available ?? 0;
      const expired = st?.expired ?? 0;
      const sellable = round(total - expired);
      const level = stockLevel(sellable, a.minStock);
      if (!st && whs.length > 1) continue; // never stocked here: noise when listing every warehouse
      if (input.onlyBelowMinimum && level === 'ok') continue;
      rows.push({
        warehouse: `${w.code} ${w.name}`,
        article: a.name,
        code: a.code,
        barcode: a.barcode || null,
        category: a.category,
        unit: a.unit,
        sellable,
        expired,
        minimum: a.minStock,
        level: LEVEL_BG[level],
        valueAtCostEUR: money(st?.value ?? 0),
        batches: (st?.batches ?? []).filter((b) => b.available !== 0).map((b) => batchView(b, s, today)),
      });
    }
  }
  return { today: today.toISOString().slice(0, 10), ...truncate(rows) };
}

/** Срокове: batches in stock that are expired or expire within `withinDays`. */
export function expiryQuery(
  s: WarehouseSnapshot,
  input: { withinDays?: number; warehouse?: string; search?: string },
  today = new Date(),
) {
  const within = Math.max(0, Math.min(3650, input.withinDays ?? 30));
  const whs = warehouseFilter(s, input.warehouse);
  const articles = new Set(search(s.articles, input.search, (a) => `${a.code} ${a.name} ${a.category}`).map((a) => a.id));
  const rows = whs
    .flatMap((w) => computeBatches(s.invoices, s.issues, w.id).map((b) => ({ w, b })))
    .filter(({ b }) => articles.has(b.articleId) && b.available > 0 && b.expiryDate && daysUntil(b.expiryDate, today) <= within)
    .sort((x, y) => x.b.expiryDate.localeCompare(y.b.expiryDate))
    .map(({ w, b }) => {
      const a = s.articles.find((x) => x.id === b.articleId);
      return { warehouse: `${w.code} ${w.name}`, article: a?.name ?? '?', code: a?.code ?? '?', unit: a?.unit ?? '', ...batchView(b, s, today) };
    });
  return { today: today.toISOString().slice(0, 10), withinDays: within, ...truncate(rows) };
}

/** Доставки / фактури: receiving documents with lines and totals. */
export function deliveriesQuery(
  s: WarehouseSnapshot,
  input: { search?: string; from?: string; to?: string; status?: string },
  today = new Date(),
) {
  const supplier = (id: string) => s.counterparties.find((c) => c.id === id);
  const article = (id: string) => s.articles.find((a) => a.id === id);
  const warehouse = (id: string) => s.warehouses.find((w) => w.id === id);
  let list = s.invoices.filter(
    (i) => (!input.from || i.date >= input.from) && (!input.to || i.date <= input.to) && (!input.status || i.status === input.status),
  );
  list = search(list, input.search, (i) =>
    [i.number, i.docType ?? 'Фактура', supplier(i.supplierId)?.name, supplier(i.supplierId)?.eik, warehouse(i.warehouseId)?.code,
      ...i.lines.flatMap((l) => [article(l.articleId)?.name, article(l.articleId)?.code, l.batch])].join(' '),
  );
  const rows = [...list]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((i) => {
      const t = invoiceTotals(i);
      return {
        document: `${i.docType ?? 'Фактура'} № ${i.number}`,
        date: i.date,
        dueDate: i.dueDate || null,
        overdue: i.status !== 'Платена' && !!i.dueDate && daysUntil(i.dueDate, today) < 0,
        status: i.status,
        supplier: supplier(i.supplierId)?.name ?? '?',
        warehouse: warehouse(i.warehouseId)?.code ?? '?',
        source: i.source,
        netEUR: money(t.net),
        vatPercent: i.vatRate,
        vatEUR: money(t.vat),
        grossEUR: money(t.gross),
        lines: i.lines.map((l) => {
          const a = article(l.articleId);
          return { article: a?.name ?? '?', code: a?.code ?? '?', quantity: l.quantity, unit: a?.unit ?? '', unitPriceEUR: l.unitPrice, lineNetEUR: money(l.quantity * l.unitPrice), batch: l.batch || null, expiryDate: l.expiryDate || null };
        }),
      };
    });
  const sum = (k: 'netEUR' | 'vatEUR' | 'grossEUR') => money(rows.reduce((x, r) => x + r[k], 0));
  return { today: today.toISOString().slice(0, 10), totals: { documents: rows.length, netEUR: sum('netEUR'), vatEUR: sum('vatEUR'), grossEUR: sum('grossEUR') }, ...truncate(rows) };
}

/** Изписвания: goods that left the warehouse. */
export function issuesQuery(
  s: WarehouseSnapshot,
  input: { search?: string; from?: string; to?: string; reason?: string; warehouse?: string },
) {
  const whs = new Set(warehouseFilter(s, input.warehouse).map((w) => w.id));
  const article = (id: string) => s.articles.find((a) => a.id === id);
  let list = s.issues.filter(
    (x) => whs.has(x.warehouseId) && (!input.from || x.date >= input.from) && (!input.to || x.date <= input.to) && (!input.reason || x.reason === input.reason),
  );
  list = search(list, input.search, (x) => `${article(x.articleId)?.name} ${article(x.articleId)?.code} ${x.batch} ${x.reason} ${x.note}`);
  const rows = [...list]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((x) => {
      const a = article(x.articleId);
      return { date: x.date, warehouse: s.warehouses.find((w) => w.id === x.warehouseId)?.code ?? '?', article: a?.name ?? '?', code: a?.code ?? '?', quantity: x.quantity, unit: a?.unit ?? '', batch: x.batch || null, reason: x.reason, note: x.note || null };
    });
  const byUnit: Record<string, number> = {};
  for (const r of rows) byUnit[r.unit] = round((byUnit[r.unit] ?? 0) + r.quantity);
  return { totalQuantityByUnit: byUnit, ...truncate(rows) };
}

/** Фирми, доставчици, складове, артикули — the master data, every field. */
export function directoryQuery(s: WarehouseSnapshot, input: { search?: string; kind?: 'доставчици' | 'складове' | 'артикули' | 'нашата фирма' }) {
  const want = (k: NonNullable<typeof input.kind>) => !input.kind || input.kind === k;
  const company = (id: string) => s.companies.find((c) => c.id === id)?.name ?? null;
  const strip = <T extends { id: string }>({ id: _id, ...rest }: T) => rest;
  const suppliers = want('доставчици')
    ? search(s.counterparties, input.search, (c) => Object.values(c).join(' ')).map((c) => {
        const delivered = s.invoices.filter((i) => i.supplierId === c.id);
        return { ...strip(c), deliveries: delivered.length, deliveredNetEUR: money(delivered.reduce((x, i) => x + invoiceTotals(i).net, 0)) };
      })
    : [];
  const warehouses = want('складове')
    ? search(s.warehouses, input.search, (w) => Object.values(w).join(' ')).map(({ id: _id, companyId, ...w }) => ({ ...w, company: company(companyId) }))
    : [];
  const articles = want('артикули') ? search(s.articles, input.search, (a) => Object.values(a).join(' ')).map(strip) : [];
  const ours = want('нашата фирма') ? search(s.companies, input.search, (c) => Object.values(c).join(' ')).map(strip) : [];
  return {
    ourCompanies: ours.slice(0, MAX_ROWS),
    suppliers: suppliers.slice(0, MAX_ROWS),
    warehouses: warehouses.slice(0, MAX_ROWS),
    articles: articles.slice(0, MAX_ROWS),
  };
}

/** True when a tool result holds no record at all — the chat must then not answer from it. */
export function isEmptyResult(r: unknown): boolean {
  if (!r || typeof r !== 'object') return true;
  const o = r as Record<string, unknown>;
  if (Array.isArray(o.rows)) return o.rows.length === 0;
  return ['ourCompanies', 'suppliers', 'warehouses', 'articles'].every((k) => !Array.isArray(o[k]) || (o[k] as unknown[]).length === 0);
}
