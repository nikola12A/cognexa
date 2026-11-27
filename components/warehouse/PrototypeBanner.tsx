'use client';

import { useWarehouseStore } from './WarehouseStore';

/** Shared, server-held data now: the banner only says whose view this is. */
export default function PrototypeBanner() {
  const { readOnly } = useWarehouseStore();
  if (!readOnly) return null;
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
      <span className="rounded-full px-3 py-1 font-semibold ring-1 ring-amber-800/40">Само за преглед</span>
      <p>Като служител виждате наличностите и можете да пускате заявки; промени в склада прави администраторът.</p>
    </div>
  );
}
