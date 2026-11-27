'use client';

import { useState } from 'react';

/**
 * A newly issued access code, shown ONCE. Only its hash is stored, so it cannot be
 * shown again later — the copy says so, and a new code is the way back.
 */
export default function CodeReveal({ who, code, onClose }: { who: string; code: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div role="status" className="surface space-y-3 p-5 ring-1 ring-[#22c55e]/40 sm:p-6">
      <p className="text-sm text-neutral-600">Код за достъп на <strong className="text-neutral-900">{who}</strong>:</p>
      <p className="font-mono text-2xl font-bold tracking-[0.15em] text-neutral-900 select-all sm:text-3xl">{code}</p>
      <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-amber-800/30">
        Запишете го или го изпратете на човека сега — после не може да се покаже отново. Ако се загуби, създайте нов код.
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} className="btn-primary px-5 py-2 text-sm">{copied ? '✓ Копирано' : 'Копирай кода'}</button>
        <button type="button" onClick={onClose} className="rounded-full px-5 py-2 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Готово</button>
      </div>
    </div>
  );
}
