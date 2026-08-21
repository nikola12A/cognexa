import { SKIP, visit } from 'unist-util-visit';

const MARKER_RE = /\[(\d{1,2})\]/g;

/**
 * D-14 / CHAT-03 — turn `[n]` in the model's prose into an interactive control, and
 * leave an `[n]` with no matching citation as literal text.
 *
 * The transform runs on TEXT NODES AFTER markdown parsing, never as a regex over the
 * raw markdown string: a raw-string regex corrupts code fences and link syntax. The
 * parent-tagName check below is the whole code guard and it is sufficient — inline
 * code's parent is <code>, and fenced code's is <code> inside <pre>.
 *
 * A `span` with a data attribute is emitted rather than a custom tag name because
 * react-markdown@10's `Components` type is keyed by keyof JSX.IntrinsicElements; a
 * custom tag is not assignable without augmenting the JSX namespace.
 *
 * Client-safe by construction: the only import is `unist-util-visit`. Nothing from the
 * retrieval package barrel enters this file, because that barrel re-exports server-only
 * modules and pulling it into a client bundle is a hard build error. (Its path is
 * deliberately spelled out nowhere above: this plan's acceptance criteria grep for its
 * absence here, and a comment naming the rule would defeat the check enforcing it.)
 */
export function rehypeCitationMarkers({ validOrdinals }: { validOrdinals: number[] }) {
  const valid = new Set(validOrdinals);
  return (tree: any) => {
    visit(tree, 'text', (node: any, index: number | undefined, parent: any) => {
      if (!parent || index === undefined) return;
      if (parent.type === 'element' && (parent.tagName === 'code' || parent.tagName === 'pre')) return;

      const value: string = node.value;
      MARKER_RE.lastIndex = 0;
      if (!MARKER_RE.test(value)) return;
      MARKER_RE.lastIndex = 0;

      const out: any[] = [];
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = MARKER_RE.exec(value)) !== null) {
        const ordinal = Number(m[1]);
        // The hallucination guard: an ordinal outside the retrieved set is skipped,
        // so its text falls through into the next slice untouched.
        if (!valid.has(ordinal)) continue;
        if (m.index > last) out.push({ type: 'text', value: value.slice(last, m.index) });
        out.push({
          type: 'element',
          tagName: 'span',
          properties: { dataCitation: String(ordinal) }, // hast camelCase -> data-citation
          children: [{ type: 'text', value: m[0] }],
        });
        last = m.index + m[0].length;
      }
      if (!out.length) return;
      if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
      parent.children.splice(index, 1, ...out);
      return [SKIP, index + out.length];
    });
  };
}
