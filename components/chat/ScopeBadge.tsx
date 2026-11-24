import { MESSAGES } from '@/lib/rag/messages';

/**
 * SCOPE-11 / SCOPE-12 — the per-turn scope label: what this answer was ALLOWED to
 * search, stated above the answer itself.
 *
 * THE POINT OF THIS COMPONENT IS THAT IT IS BORING. Its whole job is to make a
 * wrong-scope answer visible at a glance, and a correct answer and a
 * wrong-document answer are otherwise pixel-identical — same prose, same chips,
 * same confidence. One line of neutral text above the turn is the difference
 * between "the assistant is confidently wrong" and "it searched the wrong client,
 * and it said so".
 *
 * NO ICON, NO EMOJI, NO ACCENT, and none is ever added. 06-CONTEXT.md sketched a
 * magnifying-glass-prefixed form; the approved UI spec froze the copy below instead
 * and declared this badge text-only and the phase icon-free. (Described rather than
 * quoted: the plan's own check for the absence is a grep over this file, and a
 * docblock reproducing the character it forbids would fail it — the eleventh time
 * in this project a prescribed comment has broken the check it describes.) The
 * accent list is closed at three uses phase-wide and this is not one of them: a
 * coloured badge above every single turn would out-shout the send button, which is
 * the screen's one primary action.
 *
 * `clientName === null` MEANS THE FIRM-WIDE TIER, and it is a distinct value rather
 * than an empty string, so "no client was selected" cannot be confused with "a
 * client whose name failed to load".
 *
 * The `aria-label` carries the SAME string as the visible text. It is read, not
 * decorative: a reader using a screen reader needs to know the scope exactly as
 * much as a sighted one, and this is the only place the scope is stated.
 *
 * A server component on purpose — it holds no state and handles no events, so it
 * costs the client bundle nothing. Copy comes from `@/lib/rag/messages` directly;
 * the package barrel above it re-exports server-only code.
 */
export default function ScopeBadge({ clientName }: { clientName: string | null }) {
  // A client selection ALWAYS includes the firm-wide tier (`resolveScopeIds`), which
  // is why the client copy says „+ общи документи" and is not a lie by omission.
  const label =
    clientName === null
      ? MESSAGES.chatScopeBadgeShared
      : MESSAGES.chatScopeBadgeClient.replace('{clientName}', clientName);

  return (
    <span
      aria-label={label}
      className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-surface/80 px-2.5 py-1 text-xs text-neutral-600 ring-1 ring-neutral-900/5"
    >
      {label}
    </span>
  );
}
