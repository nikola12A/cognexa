'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Article, Company, Counterparty, Invoice, PurchaseRequest, StockIssue, Warehouse } from '@/lib/warehouse/types';

/**
 * Warehouse data, from the server (Supabase, via /api/sklad/*). Every screen reads
 * the same shared state, so what one person records everyone else sees.
 *
 * Writes go to the API and then re-read the state, so the screen always shows what
 * the database actually holds — no optimistic copy that could drift from it.
 * Writes throw `Error(message)` with a message fit to show the user.
 */
type State = {
  companies: Company[];
  warehouses: Warehouse[];
  counterparties: Counterparty[];
  invoices: Invoice[];
  articles: Article[];
  issues: StockIssue[];
  requests: PurchaseRequest[];
};

type Store = State & {
  articleById: (id: string) => Article | undefined;
  addWarehouse: (w: Omit<Warehouse, 'id'>) => Promise<string>;
  addCounterparty: (c: Omit<Counterparty, 'id'>) => Promise<string>;
  addArticle: (a: Omit<Article, 'id'>) => Promise<string>;
  addIssues: (rows: Omit<StockIssue, 'id'>[]) => Promise<void>;
  /** Saves a receiving document (and its original file). `fileWarning` if only the file failed. */
  addInvoice: (i: Omit<Invoice, 'id' | 'previewUrl'>, file?: File | null) => Promise<{ id: string; fileWarning?: string }>;
  /** A purchase request — the one write guests may make. */
  addRequest: (r: { articleId: string; warehouseId: string; quantity: number; requestedBy: string; note: string }) => Promise<string>;
  /** Admin: order (with supplier), reject (with reason) or mark received. */
  decideRequest: (
    id: string,
    d:
      | { status: 'Поръчана'; supplierId: string; orderedQuantity: number; expectedDate: string; decisionNote: string }
      | { status: 'Отхвърлена'; decisionNote: string }
      | { status: 'Получена' },
  ) => Promise<void>;
  refresh: () => Promise<void>;
  /** Read-only view: hides every editing control (guests). */
  readOnly: boolean;
};

const Ctx = createContext<Store | null>(null);

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { cache: 'no-store', ...init });
  } catch {
    throw new Error('Няма връзка със сървъра. Опитайте отново.');
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error ?? 'Неуспешна заявка. Опитайте отново.');
  return data as T;
}

const json = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

export function WarehouseStoreProvider({ children, readOnly = false }: { children: ReactNode; readOnly?: boolean }) {
  const [state, setState] = useState<State | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setState(await call<State>('/api/sklad/state'));
      setLoadError(null);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const write = useCallback(
    async <T,>(url: string, init: RequestInit): Promise<T> => {
      const out = await call<T>(url, init);
      await refresh();
      return out;
    },
    [refresh],
  );

  const value = useMemo<Store | null>(() => {
    if (!state) return null;
    return {
      ...state,
      readOnly,
      refresh,
      articleById: (id: string) => state.articles.find((a) => a.id === id),
      addWarehouse: async (w) => (await write<{ id: string }>('/api/sklad/warehouses', json(w))).id,
      addCounterparty: async (c) => (await write<{ id: string }>('/api/sklad/counterparties', json(c))).id,
      addArticle: async (a) => (await write<{ id: string }>('/api/sklad/articles', json(a))).id,
      addIssues: async (rows) => {
        await write('/api/sklad/issues', json({ rows }));
      },
      addRequest: async (r) => {
        const { id } = await write<{ id: string }>('/api/sklad/requests', json(r));
        window.dispatchEvent(new Event('cognexa:requests-changed'));
        return id;
      },
      decideRequest: async (id, d) => {
        await write(`/api/sklad/requests/${id}`, { ...json(d), method: 'PATCH' });
        window.dispatchEvent(new Event('cognexa:requests-changed'));
      },
      addInvoice: async (i, file) => {
        const form = new FormData();
        const { fileName: _ignored, ...data } = i;
        form.append('data', JSON.stringify({ ...data, docType: i.docType ?? 'Фактура' }));
        if (file) form.append('file', file);
        return write<{ id: string; fileWarning?: string }>('/api/sklad/receipts', { method: 'POST', body: form });
      },
    };
  }, [state, readOnly, refresh, write]);

  if (!value) {
    return (
      <div className="surface p-8 text-center text-sm text-neutral-500" aria-live="polite">
        {loadError ? (
          <>
            <p className="text-red-700">{loadError}</p>
            <button type="button" onClick={() => void refresh()} className="mt-3 font-semibold text-accent hover:underline">
              Опитай пак
            </button>
          </>
        ) : (
          'Зареждане на склада…'
        )}
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWarehouseStore(): Store {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWarehouseStore must be used inside WarehouseStoreProvider');
  return v;
}
