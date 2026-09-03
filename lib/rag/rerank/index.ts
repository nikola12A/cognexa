import 'server-only';
import { RERANK_CANDIDATE_DEPTH, RERANK_MODEL } from '../config';
import type { RetrievedChunk } from '../retrieve/types';

/**
 * FUSE-08 / D-12 — the cross-encoder reranker. THE ONLY file in this repository that
 * reaches a hosted reranking vendor.
 *
 * WHY IT HAS ITS OWN DIRECTORY. `tests/rag-boundary.test.mjs` draws the line and explains
 * it: reranking is inference but it is NOT generation, and a reranker landing inside
 * `lib/rag/retrieve/` would leave the generation-boundary assertion passing while a hosted
 * vendor call ran in the middle of retrieval. `searchChunks` calls `rerankChunks` and
 * contains no vendor literal; every vendor literal is below.
 *
 * WHY PLAIN `fetch` AND NOT A PROVIDER PACKAGE. The vendor's official provider package, at
 * its latest version, pins a provider-utils release one minor ahead of the one this tree has
 * deduped everywhere — so installing it would fork the dependency tree. That is the exact
 * trap CLAUDE.md documents for the generation provider's 4.0.46 against 4.0.45, and the one
 * plan 04-01 hit. Zero new dependencies is also the smaller surface for a client whose whole
 * job is one POST. The two exact version numbers, and the older release that WOULD dedupe if
 * a provider is ever wanted, are in `deferred-items.md` § 05-13 — deliberately there and not
 * here, because spelling that package's scope in this file trips the sibling generation
 * boundary's import detector, and the detector is right to be literal rather than clever
 * about telling a comment from an import.
 *
 * WHY NOT THE VERCEL AI GATEWAY, which the plan assumed. See `05-SEARCH-SPACE.md`
 * AMENDMENT A-1 (2026-09-03). Short version: the OIDC token expired 24 days before use
 * (401), the API key the user then created authenticates but the Gateway account has no
 * credit card on file (403, reproduced twice), and the model is reachable directly. The
 * MODEL is unchanged, so this is the same declared point in the search space reached over
 * a different wire.
 *
 * MAP BY `index`, NEVER BY ARRAY POSITION. Cohere returns `results` SORTED BY RELEVANCE,
 * each carrying the `index` of the document it scored. Pairing them back positionally hands
 * every chunk a foreign score, silently, and the output still looks like a plausible
 * ranking. `embedTexts` already encodes this lesson: there, a positional pairing gives every
 * chunk a foreign vector and reads exactly like "the model is bad at Bulgarian".
 * `assertIndexCoverage` below turns that class of bug into a throw.
 *
 * NO GENERATION MODEL IS REACHED HERE (EMB-06 / the retrieval boundary). A cross-encoder
 * returns a score, not tokens. LLM-as-reranker was explicitly rejected by plan 05-13: it
 * would re-import non-determinism into the number the gate is measured on, break the
 * retrieval/generation boundary that makes a bad answer attributable, and lose on both cost
 * and latency.
 *
 * TRIAL-KEY REALITY, and it is not a footnote. The key this was measured with is a Cohere
 * TRIAL key. Cohere's terms permit trial keys for evaluation and FORBID production or
 * commercial use, and rate-limit rerank to 10 requests/minute. So this module is complete,
 * shipped-shaped and OFF by default: `isRerankEnabled()` reads one environment variable that
 * is unset everywhere. Turning it on for customers requires a production key, and until then
 * D-12's "it ships in the live product" requirement is OWED AND UNMET rather than satisfied.
 */

/** The direct REST endpoint. Vendor literal #1 of 2, both in this file by design. */
const COHERE_RERANK_ENDPOINT = 'https://api.cohere.com/v2/rerank';

/**
 * The wire model id. `RERANK_MODEL` carries the space's declared `cohere/rerank-v3.5`; the
 * Gateway wanted the vendor prefix and the vendor's own API does not. Derived rather than
 * duplicated so the two can never drift, and asserted so a future edit that drops the prefix
 * from the config fails here instead of sending a model id nobody declared.
 */
const VENDOR_PREFIX = 'cohere/';
if (!RERANK_MODEL.startsWith(VENDOR_PREFIX)) {
  throw new Error(
    `RERANK_MODEL must keep its '${VENDOR_PREFIX}' prefix so it matches the string ` +
      `05-SEARCH-SPACE.md declares; received '${RERANK_MODEL}'.`,
  );
}
const WIRE_MODEL = RERANK_MODEL.slice(VENDOR_PREFIX.length);

/** Failure classes, so a caller and a log can name what happened without quoting a key. */
export type RerankFailure =
  | 'no-credential'
  | 'rate-limited'
  | 'http-error'
  | 'bad-response'
  | 'network';

export class RerankError extends Error {
  readonly kind: RerankFailure;
  readonly status: number | null;
  constructor(kind: RerankFailure, message: string, status: number | null = null) {
    super(message);
    this.name = 'RerankError';
    this.kind = kind;
    this.status = status;
  }
}

export type RerankOutcome = {
  /** The same chunks, reordered. Never a different set — see `assertIndexCoverage`. */
  results: RetrievedChunk[];
  /** Relevance score per `chunkId`, for diagnostics. Deliberately NOT written onto
   *  `RetrievedChunk`: `tests/citations.test.mjs` asserts an exact key set on the citation
   *  layer, and a seventh score-shaped field would have to be forbidden there too. */
  scores: Map<string, number>;
  /**
   * Wall-clock milliseconds of the VENDOR CALL, measured from just before `fetch` — it
   * deliberately EXCLUDES `waitedMs` below.
   *
   * The distinction is not pedantry. The evaluation runs behind a 6.5-second deliberate
   * throttle, so a `tookMs` that started before the sleep would report ~6500 ms on every
   * question and that number would then be quoted as the reranker's latency contribution to
   * TTFT — an eleven-fold overstatement produced by the harness measuring itself. A 429
   * retry IS included, because that delay is the vendor's and a caller experiences it.
   */
  tookMs: number;
  /** Milliseconds spent asleep in the deliberate rate-limit spacing before the call. Zero
   *  on the product path, where `minIntervalMs()` is 0. Reported so `tookMs + waitedMs`
   *  still reconstructs the wall clock and neither figure has to be inferred. */
  waitedMs: number;
  /** How many 429/5xx retries this call needed. Non-zero inflates `tookMs`, so a latency
   *  number reported without it is a latency number describing a throttle. */
  retries: number;
  /** `meta.billed_units.search_units` — the vendor's own unit of cost, recorded so the
   *  per-question cost in the tuning log is measured rather than estimated. */
  searchUnits: number | null;
};

/**
 * The deployment switch, NOT a pipeline tunable — which is why it is read here and not in
 * `lib/rag/config.ts`. It is off unless `COGNEXA_RERANK=1` is in the environment, and it is
 * set nowhere: not in `.env.local`, not in Vercel. The evaluation runner passes `rerank:
 * true` explicitly instead, so a measurement can never depend on an ambient variable
 * somebody forgot was exported.
 */
export function isRerankEnabled(): boolean {
  return process.env.COGNEXA_RERANK === '1';
}

/**
 * Minimum spacing between vendor calls, in milliseconds. ZERO by default, because a delay
 * on the product path would be a latency defect, and a TTFT measurement taken through a
 * throttle measures the throttle.
 *
 * The evaluation sets it (`COGNEXA_RERANK_MIN_INTERVAL_MS=6500`) because a trial key is
 * limited to 10 rerank requests per minute and 120 calls arriving as fast as the loop can
 * make them would spend the run discovering 429s. Deliberate spacing, not retry-driven
 * spacing: a 429 that was avoided is cheaper than one that was recovered from.
 */
function minIntervalMs(): number {
  const raw = Number(process.env.COGNEXA_RERANK_MIN_INTERVAL_MS ?? '0');
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

let lastCallFinishedAt = 0;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Every input document must be scored exactly once, and no score may name a document that
 * was not sent.
 *
 * This is the assertion that makes "map by index" a guarantee rather than an intention. A
 * vendor that silently dropped a document, or an off-by-one in the mapping, produces a
 * ranking that is complete-looking and wrong — and on a retrieval eval that reads as the
 * reranker being bad rather than as the client being broken.
 */
function assertIndexCoverage(indices: number[], sent: number): void {
  if (indices.length !== sent) {
    throw new RerankError(
      'bad-response',
      `the reranker scored ${indices.length} of ${sent} documents; a partial ranking would ` +
        'silently drop candidates from the result list',
    );
  }
  const seen = new Set<number>();
  for (const i of indices) {
    if (!Number.isInteger(i) || i < 0 || i >= sent) {
      throw new RerankError('bad-response', `the reranker returned out-of-range index ${i}`);
    }
    if (seen.has(i)) {
      throw new RerankError('bad-response', `the reranker returned index ${i} twice`);
    }
    seen.add(i);
  }
}

/**
 * Reorder `chunks` by cross-encoder relevance to `query`.
 *
 * Returns the SAME chunks in a new order. It never adds, drops or edits a row: a reranker
 * that changed the candidate set would make `recall@20` move, and `recall@20` holding still
 * across this call is the cheapest available proof that only the ordering changed.
 */
export async function rerankChunks(
  query: string,
  chunks: RetrievedChunk[],
  opts: { depth?: number; signal?: AbortSignal } = {},
): Promise<RerankOutcome> {
  const depth = opts.depth ?? RERANK_CANDIDATE_DEPTH;
  const candidates = chunks.slice(0, depth);
  const tail = chunks.slice(depth);

  // Nothing to order. Returned rather than called: one document costs a search unit and a
  // rate-limit slot to tell us what we already know.
  if (candidates.length < 2) {
    return {
      results: chunks,
      scores: new Map(),
      tookMs: 0,
      waitedMs: 0,
      retries: 0,
      searchUnits: null,
    };
  }

  const apiKey = process.env.COHERE_API_KEY;
  if (!apiKey) {
    throw new RerankError(
      'no-credential',
      'COHERE_API_KEY is not set. Reranking is enabled but no credential is available.',
    );
  }

  let retries = 0;

  // The deliberate spacing happens BEFORE the clock starts. See `tookMs` in RerankOutcome:
  // timing the sleep and calling the total "the reranker's latency" is the harness measuring
  // itself, and that number would go straight into a TTFT argument.
  let waitedMs = 0;
  const gap = minIntervalMs();
  if (gap > 0) {
    const wait = lastCallFinishedAt + gap - Date.now();
    if (wait > 0) {
      await sleep(wait);
      waitedMs = wait;
    }
  }

  const startedAt = Date.now();

  // One retry, and only for the two failures that are worth retrying. Anything else is a
  // real error and is thrown with its class so the caller can say what happened without
  // quoting a credential.
  let response: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      response = await fetch(COHERE_RERANK_ENDPOINT, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          model: WIRE_MODEL,
          query,
          documents: candidates.map((c) => c.content),
          // The FULL candidate list back, not the top five the plan's sketch requested.
          // Truncating here would destroy every cutoff below the retrieval depth: recall@10
          // and recall@20 would become unmeasurable and the reranker ceiling with them, and
          // `recall@20` holding still is the proof that only the order changed. The caller
          // truncates to its own `topK` afterwards.
          top_n: candidates.length,
        }),
        signal: opts.signal,
      });
    } catch (err) {
      lastCallFinishedAt = Date.now();
      throw new RerankError('network', `the reranker could not be reached: ${String(err)}`);
    }

    if (response.status !== 429 && response.status < 500) break;
    if (attempt === 1) break;
    retries += 1;
    const retryAfter = Number(response.headers.get('retry-after'));
    await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 6_000);
  }

  if (!response) {
    lastCallFinishedAt = Date.now();
    throw new RerankError('network', 'the reranker returned no response');
  }

  if (!response.ok) {
    lastCallFinishedAt = Date.now();
    // The body is NOT interpolated into the message: a 4xx from an auth-bearing endpoint is
    // exactly where a credential ends up echoed into a log.
    throw new RerankError(
      response.status === 429 ? 'rate-limited' : 'http-error',
      `the reranker returned HTTP ${response.status}`,
      response.status,
    );
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch {
    lastCallFinishedAt = Date.now();
    throw new RerankError('bad-response', 'the reranker returned a body that is not JSON');
  }
  lastCallFinishedAt = Date.now();

  const rows = (body as { results?: unknown }).results;
  if (!Array.isArray(rows)) {
    throw new RerankError('bad-response', 'the reranker response carries no `results` array');
  }

  const parsed = rows.map((row) => {
    const r = row as { index?: unknown; relevance_score?: unknown };
    return { index: Number(r.index), score: Number(r.relevance_score) };
  });
  assertIndexCoverage(
    parsed.map((p) => p.index),
    candidates.length,
  );

  const scores = new Map<string, number>();
  // MAPPED BY `index`. The vendor's array order is the RANKING; the position of a row in it
  // says nothing about which document it scored.
  const ordered = parsed.map((p) => {
    const chunk = candidates[p.index];
    scores.set(chunk.chunkId, p.score);
    return chunk;
  });

  const meta = (body as { meta?: { billed_units?: { search_units?: unknown } } }).meta;
  const units = Number(meta?.billed_units?.search_units);

  return {
    // The tail — anything beyond `depth` — keeps its fused order and stays behind every
    // reranked row. It was never scored, so promoting it would be a fabricated judgement.
    results: [...ordered, ...tail],
    scores,
    tookMs: Date.now() - startedAt,
    waitedMs,
    retries,
    searchUnits: Number.isFinite(units) ? units : null,
  };
}
