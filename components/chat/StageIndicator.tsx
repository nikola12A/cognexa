'use client';

import { MESSAGES } from '@/lib/rag/messages';

/**
 * The D-21 three-stage progressive loading row, and the ONLY polite live region
 * on the /chat page.
 *
 * The streaming prose must never be a live region: announcing every token as it
 * arrives is hostile to screen-reader users. Three short discrete strings —
 * „Търся в документите…" then „Подготвям отговора…" then „Отговорът е готов." —
 * are exactly what a polite region is for.
 *
 * Stage 3 („done") is announced and nothing more: a visually hidden string, no
 * dot, because the answer itself is the visual signal that generation finished.
 *
 * The row is neutral throughout. It must not borrow the reserved brand colour —
 * that list is closed at three uses phase-wide and this is not one of them — and
 * it must not borrow the tint StatusPill gives `processing` on /documents, which
 * would hand one hue two different meanings on two screens.
 *
 * No caret, no typewriter effect. The text arriving is the liveness signal.
 *
 * Copy is imported from `@/lib/rag/messages` directly; the package barrel above
 * it re-exports server-only code and cannot enter a client bundle.
 */

export type ChatStage = 'idle' | 'retrieving' | 'generating' | 'done';

export default function StageIndicator({ stage }: { stage: ChatStage }) {
  if (stage === 'idle') return null;

  const label =
    stage === 'retrieving'
      ? MESSAGES.chatStageRetrieving
      : stage === 'generating'
        ? MESSAGES.chatStageGenerating
        : null;

  return (
    <div aria-live="polite" className="flex items-center gap-2">
      {label !== null ? (
        <>
          <span
            aria-hidden="true"
            className="h-2 w-2 rounded-full bg-neutral-400 animate-pulse motion-reduce:animate-none"
          />
          <span className="text-xs text-neutral-600">{label}</span>
        </>
      ) : (
        <span className="sr-only">{MESSAGES.chatStageDone}</span>
      )}
    </div>
  );
}
