'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import {
  DEMO_COMPANIES,
  DEMO_COUNTERPARTIES,
  DEMO_INVOICES,
  DEMO_WAREHOUSES,
} from '@/lib/warehouse/demo-data';
import type { Company, Counterparty, Invoice, Warehouse } from '@/lib/warehouse/types';

/**
 * PROTOTYPE store. Holds the demo data in React state so the screens can be tried
 * end to end — adding a warehouse, a supplier or an invoice works — without
 * touching the database. Everything resets on reload, by design, until the module
 * is approved and given real tables.
 */
type Store = {
  companies: Company[];
  warehouses: Warehouse[];
  counterparties: Counterparty[];
  invoices: Invoice[];
  addWarehouse: (w: Omit<Warehouse, 'id'>) => void;
  addCounterparty: (c: Omit<Counterparty, 'id'>) => string;
  addInvoice: (i: Omit<Invoice, 'id'>) => string;
};

const Ctx = createContext<Store | null>(null);

let seq = 100;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

export function WarehouseStoreProvider({ children }: { children: ReactNode }) {
  const [warehouses, setWarehouses] = useState(DEMO_WAREHOUSES);
  const [counterparties, setCounterparties] = useState(DEMO_COUNTERPARTIES);
  const [invoices, setInvoices] = useState(DEMO_INVOICES);

  const addWarehouse = useCallback((w: Omit<Warehouse, 'id'>) => {
    setWarehouses((prev) => [...prev, { ...w, id: nextId('wh') }]);
  }, []);
  const addCounterparty = useCallback((c: Omit<Counterparty, 'id'>) => {
    const id = nextId('cp');
    setCounterparties((prev) => [...prev, { ...c, id }]);
    return id;
  }, []);
  const addInvoice = useCallback((i: Omit<Invoice, 'id'>) => {
    const id = nextId('inv');
    setInvoices((prev) => [{ ...i, id }, ...prev]);
    return id;
  }, []);

  const value = useMemo(
    () => ({
      companies: DEMO_COMPANIES,
      warehouses,
      counterparties,
      invoices,
      addWarehouse,
      addCounterparty,
      addInvoice,
    }),
    [warehouses, counterparties, invoices, addWarehouse, addCounterparty, addInvoice],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWarehouseStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWarehouseStore must be used inside WarehouseStoreProvider');
  return v;
}
