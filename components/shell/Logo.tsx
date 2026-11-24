/**
 * The Cognexa mark: a gradient tile holding a stylised spark, beside the wordmark.
 * Inline SVG on purpose — no icon library, no network request, crisp at any DPR.
 */
export default function Logo({ size = 'md', compact = false }: { size?: 'md' | 'lg'; compact?: boolean }) {
  const tile = size === 'lg' ? 'h-12 w-12 rounded-2xl' : 'h-8 w-8 rounded-xl';
  const icon = size === 'lg' ? 'h-6 w-6' : 'h-4 w-4';
  const word = size === 'lg' ? 'text-2xl' : 'text-[15px]';
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className={`${tile} grid place-items-center bg-gradient-to-br from-[#8b6cff] via-[#7c5cff] to-[#a855f7] shadow-[0_6px_20px_-6px_rgb(124_92_255/0.9),inset_0_1px_0_rgb(255_255_255/0.3)]`}
      >
        <svg viewBox="0 0 24 24" fill="none" className={`${icon} text-white`}>
          <path
            d="M12 2.5l1.9 5.6 5.6 1.9-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.9L12 2.5z"
            fill="currentColor"
          />
          <path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" fill="currentColor" opacity=".75" />
        </svg>
      </span>
      <span className={`${word} ${compact ? 'hidden sm:inline' : ''} font-display font-semibold tracking-tight text-neutral-900`}>cognexa</span>
    </span>
  );
}
