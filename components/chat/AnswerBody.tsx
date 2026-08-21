'use client';

import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { rehypeCitationMarkers } from '@/lib/ui/rehype-citation-markers';
import { detectLanguage } from '@/lib/rag/text/language';
import CitationMarker from './CitationMarker';
import type { Citation } from '@/lib/rag/chat/types';

/**
 * The assistant's answer, rendered as markdown with its `[n]` markers made
 * interactive (04-UI-SPEC §5 / §6 / §7).
 *
 * THE ELEMENT MAP IS NOT OPTIONAL. Tailwind's preflight strips every default margin
 * and list style and no typography plugin is installed, so any element left out of
 * the map below renders completely unstyled. All twenty keys are present on purpose.
 *
 * Three of those keys are security decisions rather than styling, and they must not
 * be relaxed for aesthetics:
 *
 *  - `a` renders its children as plain text, and no link target is passed through to
 *    the DOM at all. The answer is generated
 *    from untrusted, user-uploaded document content, and a clickable outbound link
 *    synthesised from that content would be a phishing surface inside the product's
 *    most trusted screen.
 *  - `img` renders nothing. A markdown image pointing at a remote URL is a
 *    data-exfiltration channel in exactly the prompt-injection scenario the
 *    injection fixture exists to test.
 *  - Headings collapse to body size. A heading emitted by the model inside a chat
 *    answer must never out-rank the page's own heading hierarchy.
 *
 * Raw HTML from model output or from document content must never be rendered.
 * react-markdown blocks it by default, and that default is a security control rather
 * than a convenience — do NOT add a plugin that re-enables raw HTML passthrough.
 * (The name of that plugin is deliberately written nowhere in this file: this plan's
 * acceptance criteria grep for its absence here, and a comment naming the rule would
 * defeat the check enforcing it.)
 *
 * The prose container is deliberately NOT a polite screen-reader live region.
 * Announcing every token as it arrives is hostile to screen-reader users, and the
 * stage indicator is the page's only such region.
 *
 * `lang` matters and is not decoration: an English answer inside a Bulgarian page is
 * read out in a Bulgarian voice by a screen reader otherwise. It is derived with the
 * same Cyrillic script test the deterministic refusal message uses, with Bulgarian as
 * the fallback for text that contains no letters at all.
 *
 * Markdown streams and renders AS IT ARRIVES, unbuffered. Incomplete syntax mid-stream
 * (`**bo`, an unclosed `[1`) renders as literal text for a frame and self-corrects.
 * That is acceptable and must not be worked around with buffering, which would defeat
 * the sub-2s first-token criterion. The O(n^2) re-parse is handled by throttling React
 * state updates in the chat hook, which does not delay the stream itself.
 */

/** h1..h4 all collapse to body size — see the security note in the docblock above. */
const HEADING_CLASS = 'mt-6 first:mt-0 text-base font-semibold text-neutral-900';

type AnswerBodyProps = {
  text: string;
  citations: Citation[];
  activeOrdinal: number | null;
  onSelectOrdinal: (ordinal: number) => void;
};

export default function AnswerBody({ text, citations, activeOrdinal, onSelectOrdinal }: AnswerBodyProps) {
  const validOrdinals = citations.map((c) => c.ordinal);

  return (
    <div className="text-base text-neutral-900" lang={detectLanguage(text) ?? 'bg'}>
      <Markdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[[rehypeCitationMarkers, { validOrdinals }]]}
        components={{
          p: ({ children }) => <p className="mt-4 first:mt-0 text-base text-neutral-900">{children}</p>,
          ul: ({ children }) => <ul className="mt-4 first:mt-0 list-disc pl-6 space-y-2">{children}</ul>,
          ol: ({ children }) => <ol className="mt-4 first:mt-0 list-decimal pl-6 space-y-2">{children}</ol>,
          li: ({ children }) => <li className="text-base text-neutral-900">{children}</li>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          h1: ({ children }) => <h1 className={HEADING_CLASS}>{children}</h1>,
          h2: ({ children }) => <h2 className={HEADING_CLASS}>{children}</h2>,
          h3: ({ children }) => <h3 className={HEADING_CLASS}>{children}</h3>,
          h4: ({ children }) => <h4 className={HEADING_CLASS}>{children}</h4>,
          code: ({ children }) => <code className="rounded bg-neutral-100 px-1 font-mono text-sm">{children}</code>,
          pre: ({ children }) => (
            <pre className="mt-4 overflow-x-auto rounded-lg bg-neutral-100 p-4 font-mono text-sm">{children}</pre>
          ),
          blockquote: ({ children }) => (
            <blockquote className="mt-4 border-l-2 border-neutral-300 pl-4 text-neutral-600">{children}</blockquote>
          ),
          hr: () => <hr className="my-6 border-neutral-200" />,
          table: ({ children }) => <table className="mt-4 w-full border-collapse text-sm">{children}</table>,
          th: ({ children }) => (
            <th className="border border-neutral-200 px-3 py-2 text-left font-semibold">{children}</th>
          ),
          td: ({ children }) => <td className="border border-neutral-200 px-3 py-2">{children}</td>,
          a: ({ children }) => <>{children}</>,
          img: () => null,
          span: (props) => {
            const ordinal = props.node?.properties?.dataCitation;
            if (!ordinal) return <span>{props.children}</span>;
            const n = Number(ordinal);
            return (
              <CitationMarker ordinal={n} active={activeOrdinal === n} onSelect={onSelectOrdinal}>
                {props.children}
              </CitationMarker>
            );
          },
        }}
      >
        {text}
      </Markdown>
    </div>
  );
}
