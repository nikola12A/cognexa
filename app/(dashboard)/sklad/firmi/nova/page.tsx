'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useWarehouseStore } from '@/components/warehouse/WarehouseStore';
import { INPUT, Label, PageHeader, Section } from '@/components/warehouse/ui';
import {
  COUNTERPARTY_ROLES,
  PAYMENT_METHODS,
  PERSON_TYPES,
  type Counterparty,
} from '@/lib/warehouse/types';

type Draft = Omit<Counterparty, 'id' | 'paymentTermDays' | 'discountPercent' | 'creditLimit'> & {
  paymentTermDays: string;
  discountPercent: string;
  creditLimit: string;
};

const EMPTY: Draft = {
  personType: 'Юридическо лице', role: 'Доставчик', name: '', eik: '', vatNumber: '',
  country: 'България', city: '', address: '', correspondenceAddress: '', representative: '',
  phone: '', email: '', website: '', contactPerson: '', bank: '', iban: '', bic: '',
  currency: 'EUR', paymentMethod: 'Банков превод', paymentTermDays: '30', priceList: 'Стандартна',
  discountPercent: '0', creditLimit: '0', notes: '', active: true,
};

export default function NewCompanyPage() {
  const router = useRouter();
  const { counterparties, addCounterparty } = useWarehouseStore();
  const [d, setD] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K) => (v: Draft[K]) => setD((p) => ({ ...p, [k]: v }));

  function validate(): string[] {
    const e: string[] = [];
    if (!d.name.trim()) e.push('Наименованието е задължително.');
    const eik = d.eik.replace(/\s/g, '');
    if (d.personType === 'Юридическо лице' && !/^(\d{9}|\d{13})$/.test(eik)) e.push('ЕИК/БУЛСТАТ трябва да е 9 или 13 цифри.');
    if (eik && counterparties.some((c) => c.eik === eik)) e.push(`Фирма с ЕИК ${eik} вече съществува.`);
    if (d.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email)) e.push('Имейлът не е валиден.');
    if (d.iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(d.iban.replace(/\s/g, '').toUpperCase())) e.push('IBAN не е във валиден формат.');
    for (const [k, label] of [['paymentTermDays', 'Срок на плащане'], ['discountPercent', 'Отстъпка'], ['creditLimit', 'Кредитен лимит']] as const) {
      const n = Number(d[k]);
      if (!Number.isFinite(n) || n < 0) e.push(`${label} трябва да е неотрицателно число.`);
    }
    if (Number(d.discountPercent) > 100) e.push('Отстъпката не може да е над 100%.');
    return e;
  }

  async function submit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    const e = validate();
    setErrors(e);
    if (e.length) return window.scrollTo({ top: 0, behavior: 'smooth' });
    setBusy(true);
    try {
      const id = await addCounterparty({
        ...d,
        name: d.name.trim(),
        eik: d.eik.replace(/\s/g, ''),
        iban: d.iban.replace(/\s/g, '').toUpperCase(),
        paymentTermDays: Number(d.paymentTermDays),
        discountPercent: Number(d.discountPercent),
        creditLimit: Number(d.creditLimit),
      });
      router.push(`/sklad/firmi/${id}`);
    } catch (err) {
      setErrors([(err as Error).message]);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      setBusy(false);
    }
  }

  const text = (k: keyof Draft, label: string, opts: { required?: boolean; type?: string; wide?: boolean; placeholder?: string; mono?: boolean } = {}) => (
    <div className={opts.wide ? 'sm:col-span-2' : ''}>
      <Label htmlFor={`cp-${k}`} required={opts.required}>{label}</Label>
      <input
        id={`cp-${k}`}
        type={opts.type ?? 'text'}
        className={`${INPUT} ${opts.mono ? 'font-mono' : ''}`}
        value={String(d[k])}
        placeholder={opts.placeholder}
        onChange={(e) => set(k)(e.target.value as never)}
      />
    </div>
  );
  const select = (k: keyof Draft, label: string, options: readonly string[]) => (
    <div>
      <Label htmlFor={`cp-${k}`}>{label}</Label>
      <select id={`cp-${k}`} className={INPUT} value={String(d[k])} onChange={(e) => set(k)(e.target.value as never)}>
        {options.map((o) => <option key={o}>{o}</option>)}
      </select>
    </div>
  );

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <PageHeader back={{ href: '/sklad/firmi', label: 'Фирми' }} eyebrow="Нов запис" title="Нова фирма" />

      {errors.length ? (
        <ul role="alert" className="space-y-1 rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {errors.map((e) => <li key={e}>• {e}</li>)}
        </ul>
      ) : null}

      <Section title="01 / Основни данни">
        <div className="grid gap-4 sm:grid-cols-2">
          {select('personType', 'Тип контрагент', PERSON_TYPES)}
          {select('role', 'Вид взаимоотношение', COUNTERPARTY_ROLES)}
          {text('name', d.personType === 'Юридическо лице' ? 'Фирмено наименование' : 'Име и фамилия', { required: true, wide: true })}
          {text('eik', 'ЕИК / БУЛСТАТ', { required: d.personType === 'Юридическо лице', mono: true })}
          {text('vatNumber', 'ДДС номер', { mono: true, placeholder: 'BG…' })}
          {text('representative', 'Представляващ', { wide: true })}
        </div>
      </Section>

      <Section title="02 / Адрес и контакти">
        <div className="grid gap-4 sm:grid-cols-2">
          {text('country', 'Държава')}
          {text('city', 'Град')}
          {text('address', 'Адрес на регистрация', { wide: true })}
          {text('correspondenceAddress', 'Адрес за кореспонденция', { wide: true })}
          {text('contactPerson', 'Лице за контакт')}
          {text('phone', 'Телефон', { type: 'tel' })}
          {text('email', 'Имейл', { type: 'email' })}
          {text('website', 'Уебсайт')}
        </div>
      </Section>

      <Section title="03 / Банкови данни">
        <div className="grid gap-4 sm:grid-cols-2">
          {text('bank', 'Банка')}
          {text('bic', 'BIC', { mono: true })}
          {text('iban', 'IBAN', { wide: true, mono: true, placeholder: 'BG00 XXXX 0000 0000 0000 00' })}
        </div>
      </Section>

      <Section title="04 / Търговски условия">
        <div className="grid gap-4 sm:grid-cols-2">
          {select('currency', 'Валута', ['EUR', 'BGN', 'USD', 'GBP'])}
          {select('paymentMethod', 'Начин на плащане', PAYMENT_METHODS)}
          {text('paymentTermDays', 'Срок на плащане (дни)', { type: 'number' })}
          {text('priceList', 'Ценова листа')}
          {text('discountPercent', 'Отстъпка (%)', { type: 'number' })}
          {text('creditLimit', 'Кредитен лимит', { type: 'number' })}
          <div className="sm:col-span-2">
            <Label htmlFor="cp-notes">Бележки</Label>
            <textarea id="cp-notes" rows={3} className={INPUT} value={d.notes} onChange={(e) => set('notes')(e.target.value)} />
          </div>
          <label className="flex items-center gap-2 text-sm text-neutral-700">
            <input type="checkbox" checked={d.active} onChange={(e) => set('active')(e.target.checked)} className="h-4 w-4" /> Активен
          </label>
        </div>
      </Section>

      <div className="flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className="btn-primary px-6 py-3 text-sm disabled:opacity-50">{busy ? 'Записване…' : 'Запази фирмата'}</button>
        <button type="button" onClick={() => router.push('/sklad/firmi')} className="rounded-full px-5 py-3 text-sm font-medium text-neutral-600 ring-1 ring-white/10 hover:text-neutral-900">Отказ</button>
      </div>
    </form>
  );
}
