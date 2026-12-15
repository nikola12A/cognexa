'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Article, Company, Counterparty, Invoice, PurchaseRequest, StockIssue, Warehouse } from '@/lib/warehouse/types';

/**
 * Warehouse data, from the server (Supabase, via /api/warehouse/*). Every screen reads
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
  /** `opts.inboxItemId`: the invoice comes from the „Входяща кутия“ — the server copies its original and refuses a second confirmation. */
  addInvoice: (i: Omit<Invoice, 'id' | 'previewUrl'>, file?: File | null, opts?: { inboxItemId?: string }) => Promise<{ id: string; fileWarning?: string }>;
  /** A purchase request — the one write guests may make. */
  addRequest: (r: { articleId: string; warehouseId: string; quantity: number; note: string }) => Promise<string>;
  /** Admin: order (with supplier), reject (with reason) or mark received. */
  decideRequest: (
    id: string,
    d:
      | { status: 'Поръчана'; supplierId: string; orderedQuantity: number; expectedDate: string; decisionNote: string }
      | { status: 'Отхвърлена'; decisionNote: string }
      | { status: 'Получена' },
  ) => Promise<void>;
  /** Corrections (admin). */
  updateWarehouse: (id: string, w: Omit<Warehouse, 'id'>) => Promise<void>;
  updateCounterparty: (id: string, c: Omit<Counterparty, 'id'>) => Promise<void>;
  updateArticle: (id: string, a: Omit<Article, 'id'>) => Promise<void>;
  updateInvoice: (id: string, i: Omit<Invoice, 'id' | 'previewUrl' | 'source' | 'fileName'>) => Promise<void>;
  deleteInvoice: (id: string) => Promise<void>;
  deleteIssue: (id: string) => Promise<void>;
  /** A request still waiting: corrected or withdrawn (staff too). */
  editRequest: (id: string, r: { quantity: number; warehouseId: string; note: string }) => Promise<void>;
  withdrawRequest: (id: string) => Promise<void>;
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
      setState(await call<State>('/api/warehouse/state'));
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
      addWarehouse: async (w) => (await write<{ id: string }>('/api/warehouse/warehouses', json(w))).id,
      addCounterparty: async (c) => (await write<{ id: string }>('/api/warehouse/counterparties', json(c))).id,
      addArticle: async (a) => (await write<{ id: string }>('/api/warehouse/articles', json(a))).id,
      addIssues: async (rows) => {
        await write('/api/warehouse/issues', json({ rows }));
      },
      addRequest: async (r) => {
        const { id } = await write<{ id: string }>('/api/warehouse/requests', json(r));
        window.dispatchEvent(new Event('cognexa:requests-changed'));
        return id;
      },
      decideRequest: async (id, d) => {
        await write(`/api/warehouse/requests/${id}`, { ...json(d), method: 'PATCH' });
        window.dispatchEvent(new Event('cognexa:requests-changed'));
      },
      updateWarehouse: async (id, w) => { await write(`/api/warehouse/warehouses/${id}`, { ...json(w), method: 'PATCH' }); },
      updateCounterparty: async (id, c) => { await write(`/api/warehouse/counterparties/${id}`, { ...json(c), method: 'PATCH' }); },
      updateArticle: async (id, a) => { await write(`/api/warehouse/articles/${id}`, { ...json(a), method: 'PATCH' }); },
      updateInvoice: async (id, i) => { await write(`/api/warehouse/receipts/${id}`, { ...json({ ...i, docType: i.docType ?? 'Фактура' }), method: 'PUT' }); },
      deleteInvoice: async (id) => { await write(`/api/warehouse/receipts/${id}`, { method: 'DELETE' }); },
      deleteIssue: async (id) => { await write(`/api/warehouse/issues/${id}`, { method: 'DELETE' }); },
      editRequest: async (id, r) => {
        await write(`/api/warehouse/requests/${id}`, { ...json(r), method: 'PUT' });
        window.dispatchEvent(new Event('cognexa:requests-changed'));
      },
      withdrawRequest: async (id) => {
        await write(`/api/warehouse/requests/${id}`, { method: 'DELETE' });
        window.dispatchEvent(new Event('cognexa:requests-changed'));
      },
      addInvoice: async (i, file, opts) => {
        const form = new FormData();
        const { fileName: _ignored, ...data } = i;
        form.append('data', JSON.stringify({ ...data, docType: i.docType ?? 'Фактура' }));
        if (opts?.inboxItemId) form.append('inboxItemId', opts.inboxItemId);
        else if (file) form.append('file', file);
        return write<{ id: string; fileWarning?: string }>('/api/warehouse/receipts', { method: 'POST', body: form });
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
