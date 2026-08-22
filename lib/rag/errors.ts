export type RagErrorCode =
  | 'CONFIG'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'DUPLICATE'
  | 'STORAGE'
  | 'DATABASE'
  | 'UNAUTHORIZED'
  // The file was readable but yielded nothing usable. A problem with the document,
  // not a server fault — it must never surface as a 500.
  | 'EXTRACTION'
  // The D-05 stale guard: another run already owns this document.
  | 'CONFLICT'
  // The embeddings provider failed or answered incoherently. 502 like STORAGE: a
  // failing UPSTREAM dependency, not a bad document — reusing EXTRACTION (422) would
  // tell the user their file is unreadable while the real problem is that OpenAI is down.
  | 'EMBEDDING'
  // The generation provider failed, rate-limited, or has no key. 502 like STORAGE and
  // EMBEDDING: a failing UPSTREAM dependency, not a bad document. Reusing EMBEDDING would
  // tell the operator their vectors are broken when it is the answer service that is down.
  // Since 2026-08-22 both run on one vendor credential, so these two codes are the only
  // thing separating "retrieval is broken" from "generation is broken".
  | 'GENERATION';

const STATUS_BY_CODE: Record<RagErrorCode, number> = {
  CONFIG: 500,
  NOT_FOUND: 404,
  VALIDATION: 400,
  DUPLICATE: 409,
  STORAGE: 502,
  DATABASE: 500,
  UNAUTHORIZED: 401,
  EXTRACTION: 422,
  CONFLICT: 409,
  EMBEDDING: 502,
  GENERATION: 502,
};

export function toHttpStatus(code: RagErrorCode): number {
  return STATUS_BY_CODE[code];
}

/**
 * The only error type `lib/rag/` throws deliberately.
 *
 * `message` is USER-FACING — it is safe to render in the UI and to return in an
 * HTTP body. The underlying failure is kept on `cause` and belongs in server
 * logs only; never surface it to a client.
 */
export class RagError extends Error {
  readonly code: RagErrorCode;
  readonly status: number;

  constructor(code: RagErrorCode, message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.name = 'RagError';
    this.code = code;
    this.status = toHttpStatus(code);
  }
}
