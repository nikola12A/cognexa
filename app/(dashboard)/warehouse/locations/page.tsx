'use client';

import { useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { Badge, EditButton, Field, FieldGrid, INPUT, Label, PageHeader } from '@/components/warehouse/ui';
import {
  WAREHOUSE_KINDS,
  WAREHOUSE_OPERATIONS,
  type Warehouse,
  type WarehouseKind,
  type WarehouseOperation,
} from '@/lib/warehouse/types';

export default function WarehousesPage() {
  const { warehouses, companies, addWarehouse, updateWarehouse, readOnly } = useWarehouseStore();
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const companyName = (id: string) => companies.find((c) => c.id === id)?.name ?? '—';

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Склад / Складове"
        title="Складове"
        description="Неограничен брой складове. За всеки — код, вид, предприятие, отговорно лице и разрешени операции."
        action={
          creating || readOnly ? null : (
            <button type="button" onClick={() => setCreating(true)} className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm">
              <span aria-hidden="true" className="text-base leading-none">+</span> Нов склад
            </button>
          )
        }
      />

      {creating ? (
        <NewWarehouseForm
          companies={companies}
          existingCodes={warehouses.map((w) => w.code)}
          onCancel={() => setCreating(false)}
          onSave={async (w) => {
            await addWarehouse(w);
            setCreating(false);
          }}
        />
      ) : null}

      <div className="grid gap-4">
        {warehouses.map((w) => editing === w.id ? (
          <NewWarehouseForm
            key={w.id}
            initial={w}
            companies={companies}
            existingCodes={warehouses.filter((x) => x.id !== w.id).map((x) => x.code)}
            onCancel={() => setEditing(null)}
            onSave={async (next) => {
              await updateWarehouse(w.id, next);
              setEditing(null);
            }}
          />
        ) : (
          <article key={w.id} className="surface overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-indigo-50 text-accent ring-1 ring-indigo-100">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-5 w-5" aria-hidden="true">
                    <path d="M3 9l9-5 9 5v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9z" strokeLinejoin="round" />
                    <path d="M7 20v-7h10v7M7 16h10" strokeLinejoin="round" />
                  </svg>
                </span>
                <div className="min-w-0">
                  <p className="font-mono text-xs font-semibold text-accent">{w.code}</p>
                  <h2 className="truncate font-display text-lg font-semibold text-neutral-900">{w.name}</h2>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone="violet">{w.kind}</Badge>
                {w.active ? <Badge tone="green">Активен</Badge> : <Badge tone="red">Неактивен</Badge>}
                {readOnly ? null : <EditButton onClick={() => setEditing(w.id)} />}
              </div>
            </div>
            <div className="px-5 py-5 sm:px-6">
              <FieldGrid>
                <Field label="Предприятие">{companyName(w.companyId)}</Field>
                <Field label="Адрес">{w.address}</Field>
                <Field label="Отговорно лице">{w.responsiblePerson}</Field>
                <Field label="Телефон">
                  <a href={`tel:${w.phone.replace(/\s/g, '')}`} className="hover:text-accent">{w.phone}</a>
                </Field>
                <Field label="Разрешени операции" wide>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    {WAREHOUSE_OPERATIONS.map((op) => (
                      <Badge key={op} tone={w.operations.includes(op) ? 'green' : 'neutral'}>
                        {w.operations.includes(op) ? '✓ ' : '✕ '}
                        {op}
                      </Badge>
                    ))}
                  </span>
                </Field>
              </FieldGrid>
            </div>
          </article>
        ))}
      </div>
    </div>
  );
}

function NewWarehouseForm({
  initial,
  companies,
  existingCodes,
  onSave,
  onCancel,
}: {
  /** Set when correcting an existing warehouse. */
  initial?: Omit<Warehouse, 'id'>;
  companies: { id: string; name: string }[];
  existingCodes: string[];
  onSave: (w: {
    code: string; name: string; kind: WarehouseKind; companyId: string; address: string;
    responsiblePerson: string; phone: string; active: boolean; operations: WarehouseOperation[];
  }) => Promise<void>;
  onCancel: () => void;
}) {
  const [code, setCode] = useState(initial?.code ?? `СК-${String(existingCodes.length + 1).padStart(3, '0')}`);
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<WarehouseKind>(initial?.kind ?? 'Основен');
  const [companyId, setCompanyId] = useState(initial ? initial.companyId : companies[0]?.id ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [person, setPerson] = useState(initial?.responsiblePerson ?? '');
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const [ops, setOps] = useState<WarehouseOperation[]>(initial?.operations ?? ['Приемане', 'Изписване']);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const c = code.trim();
    if (!c || !name.trim()) return setError('Кодът и наименованието са задължителни.');
    if (existingCodes.some((x) => x.toLowerCase() === c.toLowerCase())) return setError(`Код „${c}" вече съществува — кодът трябва да е уникален.`);
    setBusy(true);
    setError(null);
    try {
      await onSave({ code: c, name: name.trim(), kind, companyId, address: address.trim(), responsiblePerson: person.trim(), phone: phone.trim(), active, operations: ops });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="surface space-y-5 p-5 sm:p-6">
      <h2 className="font-display text-lg font-semibold text-neutral-900">{initial ? `Редактиране: ${initial.code}` : 'Нов склад'}</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <div><Label htmlFor="w-code" required>Код</Label><input id="w-code" className={INPUT} value={code} onChange={(e) => setCode(e.target.value)} /></div>
        <div><Label htmlFor="w-name" required>Наименование</Label><input id="w-name" className={INPUT} value={name} onChange={(e) => setName(e.target.value)} placeholder="напр. Склад Пловдив" /></div>
        <div>
          <Label htmlFor="w-kind">Вид</Label>
          <select id="w-kind" className={INPUT} value={kind} onChange={(e) => setKind(e.target.value as WarehouseKind)}>
            {WAREHOUSE_KINDS.map((k) => <option key={k}>{k}</option>)}
          </select>
        </div>
        <div>
          <Label htmlFor="w-company">Предприятие</Label>
          <select id="w-company" className={INPUT} value={companyId} onChange={(e) => setCompanyId(e.target.value)}>
            {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div className="sm:col-span-2"><Label htmlFor="w-addr">Адрес</Label><input id="w-addr" className={INPUT} value={address} onChange={(e) => setAddress(e.target.value)} /></div>
        <div><Label htmlFor="w-person">Отговорно лице</Label><input id="w-person" className={INPUT} value={person} onChange={(e) => setPerson(e.target.value)} /></div>
        <div><Label htmlFor="w-phone">Телефон</Label><input id="w-phone" type="tel" className={INPUT} value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
      </div>

      <fieldset>
        <legend className="mb-2 text-xs font-medium text-neutral-600">Разрешени операции</legend>
        <div className="flex flex-wrap gap-2">
          {WAREHOUSE_OPERATIONS.map((op) => {
            const on = ops.includes(op);
            return (
              <button
                key={op}
                type="button"
                aria-pressed={on}
                onClick={() => setOps((prev) => (on ? prev.filter((x) => x !== op) : [...prev, op]))}
                className={`rounded-full px-3.5 py-1.5 text-sm font-medium ring-1 transition-colors ${on ? 'bg-accent text-white ring-accent' : 'text-neutral-600 ring-white/10 hover:ring-white/20'}`}
              >
                {on ? '✓ ' : ''}{op}
              </button>
            );
          })}
        </div>
      </fieldset>

      <label className="flex items-center gap-2 text-sm text-neutral-700">
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" /> Активен
      </label>

      {error ? <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">{error}</p> : null}

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-6 py-2.5 text-sm disabled:opacity-50">{busy ? 'Записване…' : initial ? 'Запази промените' : 'Запази склада'}</button>
        <button type="button" onClick={onCancel} className="rounded-full px-5 py-2.5 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}
