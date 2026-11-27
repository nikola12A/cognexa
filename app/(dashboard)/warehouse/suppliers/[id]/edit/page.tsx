'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import SupplierForm from '@/components/warehouse/SupplierForm';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';

/** Correcting a supplier's details. Admin only — `edit` is closed to staff by the middleware. */
export default function EditSupplierPage() {
  const { id } = useParams<{ id: string }>();
  const { counterparties } = useWarehouseStore();
  const c = counterparties.find((x) => x.id === id);
  if (!c) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500">
        Фирмата не е намерена. <Link href="/warehouse/suppliers" className="text-accent">Към списъка</Link>
      </div>
    );
  }
  return <SupplierForm key={c.id} editing={c} />;
}
