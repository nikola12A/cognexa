import type { ChunkListItem } from '@/lib/rag';

/**
 * D-24's chunk table: one row per chunk, ordered by `chunkIndex` (the query already
 * returns them that way), with its ordinal, page range, token count, heading path and
 * full text.
 *
 * No `'use client'`: static markup over server-supplied props.
 */

const DASH = '—';

/**
 * A chunk that spans a page break shows a range — the visible proof of EXT-05, and the
 * same closed range the page's empty-page derivation expands into individual integers.
 * `null` on both ends is the correct rendering for DOCX/TXT/MD, which have no pages at
 * all (D-20); no synthetic numbering.
 */
function formatPages(pageFrom: number | null, pageTo: number | null): string {
  if (pageFrom === null && pageTo === null) return DASH;
  if (pageFrom === null) return String(pageTo);
  if (pageTo === null) return String(pageFrom);
  return pageFrom === pageTo ? String(pageFrom) : `${pageFrom}–${pageTo}`;
}

export default function ChunkTable({ chunks }: { chunks: ChunkListItem[] }) {
  if (chunks.length === 0) {
    return (
      <div className="rounded-xl border border-neutral-200 bg-white p-8 text-center text-sm text-neutral-500">
        Няма части. Ако документът е „Готов“, това е грешка — натиснете „Опитай пак“.
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-neutral-200 bg-white">
      <table className="w-full border-collapse text-left text-sm">
        <thead className="sticky top-0 z-10 bg-neutral-50 text-xs text-neutral-500">
          <tr className="border-b border-neutral-200">
            <th scope="col" className="px-3 py-2 font-medium">
              #
            </th>
            <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
              Стр.
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Токени
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Заглавие
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Текст
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutral-200 align-top">
          {chunks.map((chunk) => (
            <tr key={chunk.id}>
              <td className="px-3 py-3 text-xs tabular-nums text-neutral-500">
                {chunk.chunkIndex}
              </td>
              <td className="px-3 py-3 text-xs whitespace-nowrap tabular-nums text-neutral-500">
                {formatPages(chunk.pageFrom, chunk.pageTo)}
              </td>
              <td className="px-3 py-3 text-xs tabular-nums text-neutral-500">
                {chunk.tokenCount}
              </td>
              <td className="max-w-48 px-3 py-3 text-xs break-words text-neutral-500">
                {chunk.headingPath ?? DASH}
              </td>
              {/* The FULL chunk text, rendered in its entirety — non-negotiable. This cell
                  is exactly what makes Cyrillic mojibake visible to a human on the deployed
                  preview, which is this phase's EXIT GATE. Do NOT clamp, shorten or
                  ellipsize it for tidiness: a shortened cell can hide the corrupt tail of a
                  chunk and the gate would then pass on a document that is broken. */}
              <td className="min-w-80 px-3 py-3 font-normal break-words whitespace-pre-wrap">
                {chunk.content}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
