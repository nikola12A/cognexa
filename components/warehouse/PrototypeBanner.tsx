'use client';

import { useState } from 'react';
import { useWarehouseStore } from './WarehouseStore';

export default function PrototypeBanner() {
  const { resetDemo, readOnly } = useWarehouseStore();
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-800 ring-1 ring-amber-800/30">
      <p className="min-w-0 flex-1">
        <strong className="font-semibold">Прототип с демо данни.</strong> Всички фирми, хора и суми са измислени. Промените
        се пазят до затваряне на раздела и не се записват в базата.
      </p>
      {readOnly ? (
        <span className="rounded-full px-3 py-1 font-semibold ring-1 ring-amber-800/40">Само за преглед</span>
      ) : confirm ? (
        <span className="flex items-center gap-2">
          <button type="button" onClick={() => { resetDemo(); setConfirm(false); }} className="rounded-full bg-amber-800/20 px-3 py-1 font-semibold hover:bg-amber-800/30">Да, нулирай</button>
          <button type="button" onClick={() => setConfirm(false)} className="rounded-full px-3 py-1 hover:bg-amber-800/10">Отказ</button>
        </span>
      ) : (
        <button type="button" onClick={() => setConfirm(true)} className="rounded-full px-3 py-1 font-semibold ring-1 ring-amber-800/40 hover:bg-amber-800/10">
          Нулирай демо данните
        </button>
      )}
    </div>
  );
}
