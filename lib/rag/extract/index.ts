/**
 * The extraction dispatch: bytes + mime type -> one ExtractedDocument shape.
 *
 * This is the ONLY import site the pipeline needs. It is deliberately NOT wired
 * into lib/rag/index.ts — the barrel re-exports server-only modules and is
 * updated once, in plan 04.
 */
import { RagError } from '../errors';
import { MESSAGES } from '../messages';
import { extractDocx } from './docx';
import { extractPdf } from './pdf';
import { extractPlainText } from './text';
import type { ExtractedDocument } from './types';

export type { ExtractedBlock, ExtractedDocument, ExtractedPage } from './types';
export { extractPdf } from './pdf';
export { extractDocx } from './docx';
export { extractPlainText, decodeTextFile } from './text';

/**
 * `mimeType` is `string`, not `AllowedMimeType`: the value arrives from a database
 * row written by an earlier upload, so the type system cannot vouch for it. The
 * `default` branch is the real guard, and it throws the Bulgarian
 * unsupported-type copy rather than crashing.
 *
 * The four cases are exactly the keys of ALLOWED_MIME_TYPES in lib/rag/config.ts.
 */
export async function extractDocument(
  bytes: Uint8Array,
  mimeType: string,
): Promise<ExtractedDocument> {
  switch (mimeType) {
    case 'application/pdf':
      return extractPdf(bytes);
    case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
      return extractDocx(bytes);
    case 'text/plain':
      return extractPlainText(bytes, 'text/plain');
    case 'text/markdown':
      return extractPlainText(bytes, 'text/markdown');
    default:
      throw new RagError('EXTRACTION', MESSAGES.unsupportedType);
  }
}
