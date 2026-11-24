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

export default function CitationMarker({ ordinal, active, onSelect }: CitationMarkerProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(ordinal)}
      aria-label={`Източник ${ordinal}`}
      className={[
        'mx-0.5 inline-flex -translate-y-px items-center rounded-md px-1.5 py-px align-baseline text-[11px] leading-4 font-semibold',
        'transition-colors hover:bg-accent hover:text-white',
        'focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2',
        active ? 'bg-accent text-white' : 'bg-indigo-50 text-accent ring-1 ring-indigo-100',
      ].join(' ')}
    >
      {/* The bare number: the pill itself reads as the bracket. */}
      {ordinal}
    </button>
  );
}
