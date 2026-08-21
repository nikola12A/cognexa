'use client';

import type { ReactNode } from 'react';

/**
 * The inline `[n]` in the answer prose (04-UI-SPEC §7, D-14 / D-16).
 *
 * This component is only ever mounted for an ordinal that HAS a matching citation.
 * The unmatched case never reaches here at all: the rehype plugin leaves an ordinal
 * with no matching citation as literal text in the surrounding prose, so there is no
 * button, no underline and no cursor change. That asymmetry is the hallucination
 * guard, and keeping it in the plugin rather than in a branch here is what makes it
 * impossible to defeat by styling.
 *
 * Rendered at rest in neutral; the brand colour is reached for only while this marker
 * is hovered or while its chip is open — the second of the three uses the colour
 * contract allows, the pairing between a marker and its evidence.
 *
 * Inline markers are small on purpose. WCAG 2.5.8 explicitly exempts targets inside a
 * block of text, and the accessible-size control for the same action is the citation
 * chip below the prose, which is a full-size button.
 */

type CitationMarkerProps = {
  ordinal: number;
  /** True while this marker's chip is the open one. One chip is open at a time. */
  active: boolean;
  onSelect: (ordinal: number) => void;
  children: ReactNode;
};

export default function CitationMarker({ ordinal, active, onSelect, children }: CitationMarkerProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(ordinal)}
      aria-label={`Източник ${ordinal}`}
      className={[
        'align-baseline text-xs font-semibold underline decoration-dotted underline-offset-4',
        'transition-colors hover:text-accent',
        'focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
        active ? 'text-accent' : 'text-neutral-600',
      ].join(' ')}
    >
      {children}
    </button>
  );
}
