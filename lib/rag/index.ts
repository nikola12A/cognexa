// The public surface of lib/rag.
// Route handlers import from here ONLY — never from lib/rag/store/* directly.

export type {
  DocumentStatus,
  DocumentRecord,
  DocumentSummary,
  ClientSummary,
  ChunkListItem,
  ChunkForEmbedding,
  ChunkEmbeddingStatus,
} from './types';

export { RagError, toHttpStatus } from './errors';
export type { RagErrorCode } from './errors';

export {
  STORAGE_BUCKET,
  MAX_UPLOAD_BYTES,
  SIGNED_UPLOAD_TTL_SECONDS,
  ALLOWED_MIME_TYPES,
  ALLOWED_TYPE_LABEL,
  EMBEDDING_MODEL,
  EMBEDDING_DIMS,
  CHUNK_TARGET_TOKENS,
  CHUNK_OVERLAP_TOKENS,
  MIN_CHARS_PER_PAGE,
  PROCESSING_STALE_AFTER_MS,
  DOCUMENTS_POLL_INTERVAL_MS,
  LANGUAGE_CYRILLIC_RATIO,
  MIN_SIMILARITY,
  SEARCH_DEFAULT_TOP_K,
  SEARCH_MIN_TOP_K,
  SEARCH_MAX_TOP_K,
  SEARCH_MAX_QUERY_CHARS,
  // Phase 4 — chat, citations, refusal. Route handlers import these from the
  // barrel; client components keep importing @/lib/rag/config directly, because
  // the barrel re-exports `server-only` modules.
  CHAT_ABSTENTION_MARKER,
  CHAT_MAX_HISTORY_MESSAGES,
  CHAT_MAX_OUTPUT_TOKENS,
  CITATION_SNIPPET_MAX_CHARS,
  CHAT_AUTOSCROLL_THRESHOLD_PX,
  CHAT_EXAMPLE_QUESTIONS,
} from './config';
export type { AllowedMimeType } from './config';

// User-facing Bulgarian failure copy (D-17). The UI renders these verbatim, and
// `documents.error_message` stores the same strings.
export { MESSAGES } from './messages';

// --- Text primitives (pure; no I/O) -----------------------------------------
// Phase 4 MUST call this same function on the user's query — corpus and query
// have to be normalised identically, or a query containing a curly quote, a soft
// hyphen or a non-NFC composed character embeds differently from the text it is
// meant to match (PITFALLS Pitfall 15).
export { normalizeExtractedText } from './text/normalize';
export { detectLanguage } from './text/language';
export { checkExtractionIntegrity, mojibakeReport } from './text/integrity';
export type { IntegrityVerdict } from './text/integrity';
// LEX-01. The query side of the ONE normaliser that also wrote `chunks.content_norm`.
// Exported here because `app/api/chat/route.ts` needs the question's terms to hand to
// `judgeRelevance` — and a second normaliser at that call site is exactly the asymmetry
// `lib/rag/text/lexical.ts` exists to make impossible.
export { lexicalTerms, normalizeForLexical } from './text/lexical';
// Everything else under lib/rag/text/ (dewrap, sentences, tokens) stays internal:
// it is an implementation detail of extraction and chunking, not a public API.

// --- Extraction and chunking -------------------------------------------------
export { extractDocument } from './extract';
export type { ExtractedDocument, ExtractedPage, ExtractedBlock } from './extract/types';
export { chunkDocument, chunkStats } from './chunk';
export type { ChunkDraft, ChunkStats } from './chunk/types';

// Schema-derived row aliases. These are `export type` only — they are erased at
// compile time, so re-exporting them here does NOT pull the `server-only`
// guarded module into a client bundle.
// Pure helpers — no I/O, safe to import from anywhere.
export { slugifyFilename, buildStoragePath, validateUploadRequest } from './store/paths';
export type { UploadRequestInput, ValidatedUploadRequest } from './store/paths';

// --- Embeddings (Phase 3) ----------------------------------------------------
// `composeEmbedText` and `planBatches` are pure. `embedTexts` / `embedQuery` reach
// OpenAI and pull in `server-only` — they are exported from the server-only block below.
export { composeEmbedText } from './embed/compose';
export { planBatches } from './embed/batch';

// Server-only I/O. These pull in `server-only`, so importing lib/rag from a
// client component is a build error — which is the point.
export {
  findByContentHash,
  createDocument,
  listDocuments,
  getDocument,
  deleteDocumentRow,
  claimForProcessing,
  markReady,
  markFailed,
} from './store/documents';
export { sharedClientId } from './store/clients';
// SCOPE-01 / SCOPE-02 / SCOPE-10. The client store. `assertClientInTenant` is exported
// because the two retrieval route handlers call it directly on their own request body —
// a client-supplied uuid is not a scope, and the check has to happen at the boundary the
// uuid arrives through, not only inside the write that uses it.
export {
  listClients,
  createClient,
  renameClient,
  archiveClient,
  restoreClient,
  assertClientInTenant,
} from './store/clients';
export {
  replaceChunks,
  listChunks,
  listChunksForEmbedding,
  listChunksNeedingEmbedding,
  updateChunkEmbeddings,
  countEmbeddedChunks,
  listChunkHeadingPaths,
  findExistingContentHashes,
} from './store/chunks';
// SCOPE-06 / SCOPE-13. What the scoped second read returns per chunk.
export type { ChunkHeadingInfo } from './store/chunks';
export { listClientNames } from './store/clients';
export { listDocumentIdsForClients, countDocumentsByClient } from './store/documents';
// SCOPE-02. The reassignment write.
export { assignDocumentClient } from './store/documents';
export { processDocument } from './process';
export type { ProcessResult } from './process';
export { createSignedUpload, removeObject, downloadObject } from './store/storage';
export type { SignedUpload } from './store/storage';
// The only OpenAI call sites in the product.
export { embedTexts } from './embed';
export { embedQuery } from './embed/query';

// --- Retrieval (Phase 3) -----------------------------------------------------
// `searchChunks` owns the ONLY vector-search RPC call site in the repository.
export { searchChunks } from './retrieve';
export type { RetrievedChunk, SearchOptions, SearchResult } from './retrieve/types';
// SCOPE-05 (Phase 6). The REQUIRED retrieval scope and its pure resolver. `./retrieve/scope`
// carries no runtime import of anything server-guarded, so a client component still imports
// the type from there directly rather than through this barrel — the same rule that applies
// to '@/lib/rag/config' and '@/lib/rag/citations'.
export type { ClientScope } from './retrieve/scope';
export { resolveScopeIds, deriveSharedClientId, ClientScopeSchema } from './retrieve/scope';
// REFUSE-02 (Phase 5). The refusal decision, pure and unit-tested. Re-exported here for
// the chat route's convenience only — `./retrieve/relevance` has no runtime import at
// all and stays importable directly by anything that must not pull this barrel's
// server-guarded modules into its bundle.
export { judgeRelevance } from './retrieve/relevance';
export type { RelevanceReason, RelevanceVerdict } from './retrieve/relevance';

// --- Citations (Phase 4) -----------------------------------------------------
// Pure and I/O-free. Client components still import '@/lib/rag/citations'
// directly rather than through this barrel, for the reason stated above: the
// barrel re-exports modules that are guarded to the server.
export { buildCitations, extractCitedOrdinals } from './citations';

// --- Prompt assembly (Phase 4, CHAT-06) --------------------------------------
export { buildRagPrompt } from './prompt';
export type { PromptEnvelope, PromptSegment, PromptSegmentId } from './prompt';
// formatContextBlock is exported so the lib/ai/ lift has a named seam to grab.
export { formatContextBlock } from './prompt/context';

// --- Generation (Phase 4). The pump is server-only; the marker machine is pure. ---
export { pumpWithAbstentionGate, classifyGenerationError } from './chat/pump';
export { createAbstentionState, pushDelta, finishStream } from './chat/marker';

export type {
  DocumentRow,
  DocumentInsert,
  DocumentUpdate,
  ChunkRow,
  ChunkInsert,
  SearchChunksScopedArgs,
  SearchChunksScopedResult,
} from './store/client';

// The chat contract shared by the route handler and the client. `export type` only,
// so it is erased at compile time and re-exporting it here pulls nothing new into
// any bundle.
export type { Citation, ChatMessage } from './chat/types';
