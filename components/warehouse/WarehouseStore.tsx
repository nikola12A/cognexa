'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  DEMO_ARTICLES,
  DEMO_COMPANIES,
  DEMO_COUNTERPARTIES,
  DEMO_INVOICES,
  DEMO_ISSUES,
  DEMO_WAREHOUSES,
} from '@/lib/warehouse/demo-data';
import type { Article, Company, Counterparty, Invoice, StockIssue, Warehouse } from '@/lib/warehouse/types';

/**
 * PROTOTYPE store. Holds the demo data in React state so the screens can be tried
 * end to end — adding a warehouse, a supplier or an invoice works — without
 * touching the database. Changes are kept in sessionStorage so a reload (phones do
 * that often) does not wipe a review in progress; closing the tab or „Нулирай"
 * restores the demo data. Replaced by real tables once the module is approved.
 */
const SESSION_KEY = 'cognexa-sklad-demo-v3';

type Snapshot = {
  warehouses: Warehouse[];
  counterparties: Counterparty[];
  invoices: Invoice[];
  articles: Article[];
  issues: StockIssue[];
};

function readSnapshot(): Snapshot | null {
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Snapshot) : null;
  } catch {
    return null;
  }
}
type Store = {
  companies: Company[];
  warehouses: Warehouse[];
  counterparties: Counterparty[];
  invoices: Invoice[];
  articles: Article[];
  issues: StockIssue[];
  articleById: (id: string) => Article | undefined;
  addArticle: (a: Omit<Article, 'id'>) => string;
  addIssues: (rows: Omit<StockIssue, 'id'>[]) => void;
  addWarehouse: (w: Omit<Warehouse, 'id'>) => void;
  addCounterparty: (c: Omit<Counterparty, 'id'>) => string;
  addInvoice: (i: Omit<Invoice, 'id'>) => string;
  resetDemo: () => void;
  /** Read-only view: hides every editing control. Off unless the layout turns it on. */
  readOnly: boolean;
};

const Ctx = createContext<Store | null>(null);

let seq = 100;
const nextId = (prefix: string) => `${prefix}-${++seq}`;

export function WarehouseStoreProvider({ children, readOnly = false }: { children: ReactNode; readOnly?: boolean }) {
  const [warehouses, setWarehouses] = useState(DEMO_WAREHOUSES);
  const [counterparties, setCounterparties] = useState(DEMO_COUNTERPARTIES);
  const [invoices, setInvoices] = useState(DEMO_INVOICES);
  const [articles, setArticles] = useState(DEMO_ARTICLES);
  const [issues, setIssues] = useState(DEMO_ISSUES);

  // Restore after mount (not in the initial state) so server and client render the
  // same markup. Persist only after a user change (`dirty`), so the defaults can
  // never overwrite a saved session while the restore is still being applied.
  const dirty = useRef(false);
  useEffect(() => {
    const snap = readSnapshot();
    if (snap) {
      setWarehouses(snap.warehouses);
      setCounterparties(snap.counterparties);
      setInvoices(snap.invoices);
      setArticles(snap.articles);
      setIssues(snap.issues);
    }
  }, []);
  useEffect(() => {
    if (!dirty.current) return;
    try {
      // Object URLs of uploaded photos do not survive a reload; drop them.
      const snap: Snapshot = { warehouses, counterparties, invoices: invoices.map(({ previewUrl: _p, ...i }) => i), articles, issues };
      window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(snap));
    } catch {
      /* storage full or blocked: the prototype still works in memory */
    }
  }, [warehouses, counterparties, invoices, articles, issues]);

  const resetDemo = useCallback(() => {
    dirty.current = false;
    try {
      window.sessionStorage.removeItem(SESSION_KEY);
    } catch {
      /* ignore */
    }
    setWarehouses(DEMO_WAREHOUSES);
    setCounterparties(DEMO_COUNTERPARTIES);
    setInvoices(DEMO_INVOICES);
    setArticles(DEMO_ARTICLES);
    setIssues(DEMO_ISSUES);
  }, []);

  const articleById = useCallback((id: string) => articles.find((a) => a.id === id), [articles]);
  const addArticle = useCallback((a: Omit<Article, 'id'>) => {
    dirty.current = true;
    const id = nextId('art');
    setArticles((prev) => [...prev, { ...a, id }]);
    return id;
  }, []);
  const addIssues = useCallback((rows: Omit<StockIssue, 'id'>[]) => {
    dirty.current = true;
    setIssues((prev) => [...prev, ...rows.map((r) => ({ ...r, id: nextId('iss') }))]);
  }, []);

  const addWarehouse = useCallback((w: Omit<Warehouse, 'id'>) => {
    dirty.current = true;
    setWarehouses((prev) => [...prev, { ...w, id: nextId('wh') }]);
  }, []);
  const addCounterparty = useCallback((c: Omit<Counterparty, 'id'>) => {
    dirty.current = true;
    const id = nextId('cp');
    setCounterparties((prev) => [...prev, { ...c, id }]);
    return id;
  }, []);
  const addInvoice = useCallback((i: Omit<Invoice, 'id'>) => {
    dirty.current = true;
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
      articles,
      issues,
      articleById,
      addArticle,
      addIssues,
      addWarehouse,
      addCounterparty,
      addInvoice,
      resetDemo,
      readOnly,
    }),
    [warehouses, counterparties, invoices, articles, issues, articleById, addArticle, addIssues, addWarehouse, addCounterparty, addInvoice, resetDemo, readOnly],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWarehouseStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWarehouseStore must be used inside WarehouseStoreProvider');
  return v;
}
