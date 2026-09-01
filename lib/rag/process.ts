import 'server-only';

import { RagError } from './errors';
import { MESSAGES } from './messages';

// Imports below are ordered by PIPELINE STEP, not alphabetically. The order of
// the steps is load-bearing (the integrity gate must run before chunking, and
// language detection after the mojibake gate), so reading the imports top to
// bottom is reading the pipeline.
import { claimForProcessing, markFailed, markReady } from './store/documents';
import { downloadObject } from './store/storage';
import { extractDocument } from './extract';
import { checkExtractionIntegrity } from './text/integrity';
import { detectLanguage } from './text/language';
import { chunkDocument, chunkStats } from './chunk';
import { listChunksForEmbedding, replaceChunks, updateChunkEmbeddings } from './store/chunks';
import { composeEmbedText, embedTexts } from './embed';

/**
 * The missing link in the product: download -> extract -> gate -> chunk -> persist.
 *
 * Before this file existed, every document sat at `status = 'uploaded'` forever
 * because nothing triggered extraction. Everything here is synchronous inside one
 * Vercel function invocation (no queue, by decision) — the route declares
 * `maxDuration = 300`, and a measured 30-page document is a ~2 s job.
 */

export type ProcessResult = {
  documentId: string;
  status: 'ready';
  pageCount: number | null;
  charCount: number;
  chunkCount: number;
  embeddedCount: number;
  language: 'bg' | 'en' | null;
  emptyPages: number[];
  tokenMin: number;
  tokenMean: number;
  tokenMax: number;
};

export async function processDocument(id: string): Promise<ProcessResult> {
  // 1. The claim. Throws NOT_FOUND (404) for an unknown id and CONFLICT (409) when
  //    another run genuinely owns the document (D-05).
  //
  //    This call is deliberately OUTSIDE the try/catch below. The catch marks the
  //    document `failed`; a REFUSED claim must never overwrite the status of a run
  //    that is currently in flight, which is exactly what would happen if a 409
  //    were routed through the failure path.
  const doc = await claimForProcessing(id);

  try {
    // 2. Bytes. The upload path never touches a file body; this is the one read.
    const bytes = await downloadObject(doc.storage_path);

    // 3. Extract. `mime_type` comes from the row written at upload time, and the
    //    dispatch's default arm throws EXTRACTION (422) for anything unsupported.
    const extracted = await extractDocument(bytes, doc.mime_type);

    // 4. The measurement text: every block of every page, in order. This is what
    //    the integrity gates and `char_count` are computed over — not the raw
    //    file, and not the chunk output.
    const text = extracted.pages
      .flatMap((page) => page.blocks.map((block) => block.text))
      .join('\n\n');

    // 5. The gates (D-13 chars/page, D-14 mojibake), BEFORE any chunking.
    //    This single call closes EXT-04 and EXT-06: a scanned PDF becomes a
    //    `failed` row reading "Не е открит текстов слой …" instead of a 500, a
    //    `ready` row with zero chunks, or an endless spinner. `detail` carries the
    //    measurement and goes to the server log only; the user gets `message`.
    const verdict = checkExtractionIntegrity({ text, pageCount: extracted.pageCount });
    if (!verdict.ok) {
      console.error('[EXTRACTION]', id, verdict.reason, verdict.detail);
      throw new RagError('EXTRACTION', verdict.message);
    }

    // 6. Language (D-22), AFTER the mojibake gate. UTF-8-read-as-cp1252 Bulgarian
    //    is all-Latin, so detecting first would confidently label corruption 'en'.
    const language = detectLanguage(text);

    // 7. Chunk (CHUNK-01, CHUNK-03, EXT-05).
    const drafts = chunkDocument(extracted);
    if (drafts.length === 0) {
      // A `ready` document with zero chunks is one of the outcomes this phase
      // explicitly forbids: it is invisible in the UI and silently unanswerable.
      throw new RagError('EXTRACTION', MESSAGES.emptyDocument);
    }

    // 8. Persist (D-06). Replace, never append — a retry can leave no mixture.
    const chunkCount = await replaceChunks(id, drafts);

    // 8b. Embed (D-01, EMB-01/EMB-03). Deliberately BETWEEN replaceChunks and
    //     markReady, and deliberately inside the try: any throw here reaches the
    //     catch below, which marks the document `failed` with a Bulgarian message
    //     and the „Опитай пак“ button (D-03).
    //
    //     The invariant this buys: `status = 'ready'` means EVERY chunk of this
    //     document carries a current-model vector. The rejected alternative
    //     (`ready` with some NULL vectors) is silent by construction, because
    //     the retrieval function already filters `c.embedding is not null` on its
    //     vector arm and would simply
    //     skip the missing content with no signal anywhere.
    //
    //     D-04: no per-chunk cache lives here. replaceChunks deletes and re-inserts,
    //     so a cache would have to survive an id change, and a mis-keyed cache pairs
    //     a foreign vector with correct text — which reads exactly like a bad
    //     embedding model during the gate. 55 chunks is ~25k tokens, ~$0.0005.
    //     Skip logic exists only in the backfill script, as a query predicate.
    const forEmbedding = await listChunksForEmbedding(id);
    if (forEmbedding.length !== chunkCount) {
      console.error('[EMBEDDING] read-back mismatch', id, `${forEmbedding.length} vs ${chunkCount}`);
      throw new RagError('DATABASE', MESSAGES.chunkWriteFailed);
    }
    const vectors = await embedTexts(
      // D-05: heading_path + blank line + content. chunks.content is NEVER modified
      // (D-06) — only the string handed to OpenAI differs, so Phase 4 can quote the
      // chunk verbatim in a citation without a synthetic heading prefix appearing.
      forEmbedding.map((c) => composeEmbedText(c.headingPath, c.content)),
    );
    await updateChunkEmbeddings(forEmbedding.map((c, i) => ({ id: c.id, embedding: vectors[i] })));
    const embeddedCount = forEmbedding.length;

    // 9. Terminal success. `extracted.emptyPages` is deliberately NOT passed here;
    //    see the comment on the summary line below.
    const stats = chunkStats(drafts);
    await markReady(id, {
      pageCount: extracted.pageCount,
      charCount: text.length,
      chunkCount,
      language,
    });

    // 10. The log is the operator's only view of what actually happened.
    if (extracted.warnings.length > 0) {
      console.warn('[EXTRACTION] warnings', id, extracted.warnings);
    }

    // D-16: this log line is the ONLY durable record of the exact empty-page list.
    // There is no `documents` column for it and Phase 2 adds no migration, so it is
    // deliberately not persisted — `markReady` does not accept it, and the
    // ProcessResult that carries it is returned to a fire-and-forget POST whose body
    // the browser never reads (D-01). The debug view at /documents/[id] re-derives an
    // APPROXIMATION from the chunks' page ranges. Log the page numbers, not just the
    // count: they cannot be recovered from anywhere else.
    console.info(
      '[PROCESS]',
      id,
      `pages: ${extracted.pageCount ?? 'n/a'}`,
      `chars: ${text.length}`,
      `chunks: ${chunkCount}`,
      `embedded: ${embeddedCount}`,
      `tokens min/mean/max: ${stats.tokenMin}/${stats.tokenMean}/${stats.tokenMax}`,
      `language: ${language ?? 'n/a'}`,
      `emptyPages: ${extracted.emptyPages.length} [${extracted.emptyPages.join(', ')}]`,
    );

    // 11. The smoke script is the one consumer that actually reads this.
    return {
      documentId: id,
      status: 'ready',
      pageCount: extracted.pageCount,
      charCount: text.length,
      chunkCount,
      embeddedCount,
      language,
      emptyPages: extracted.emptyPages,
      tokenMin: stats.tokenMin,
      tokenMean: stats.tokenMean,
      tokenMax: stats.tokenMax,
    };
  } catch (err) {
    // D-18: the string written to `documents.error_message` is the SAME string the
    // HTTP response carries, so the red pill and the API body can never disagree.
    // A non-RagError is a genuine server fault and must not leak its text to a user.
    const message = err instanceof RagError ? err.message : MESSAGES.processingFailed;
    console.error('[PROCESS]', id, err);
    await markFailed(id, message).catch((e) =>
      console.error('[PROCESS] markFailed also failed', id, e),
    );
    throw err instanceof RagError ? err : new RagError('EXTRACTION', message, err);
  }
}
