/** Entries of one group render as ONE dropdown in the tabs (the list itself stays flat). */
export const SECTION_GROUPS = { recipes: { label: 'Рецепти' } } as const;
export type SectionGroup = keyof typeof SECTION_GROUPS;

/** The warehouse module's sections, shared by the header dropdown and the tabs. `admin`: hidden from staff (the server closes them too). */
export const WAREHOUSE_SECTIONS: readonly { href: string; label: string; hint: string; admin?: boolean; group?: SectionGroup }[] = [
  { href: '/warehouse/locations', label: 'Складове', hint: 'Обекти, видове и разрешени операции' },
  { href: '/warehouse/products', label: 'Артикули', hint: 'Номенклатура: код, баркод, мярка, минимум' },
  { href: '/warehouse/stock', label: 'Наличности', hint: 'Колко има, под минимума, изписване' },
  { href: '/warehouse/batches', label: 'Партиди', hint: 'Срок на годност и изтичащи' },
  { href: '/warehouse/suppliers', label: 'Фирми', hint: 'Фирмени данни: ЕИК, ДДС, адрес, банка', admin: true },
  { href: '/warehouse/deliveries', label: 'Доставки', hint: 'Какво ни е доставено, кога, от кого и на каква цена', admin: true },
  { href: '/warehouse/invoices', label: 'Фактури', hint: 'Снимка, файл или ръчно въвеждане', admin: true },
  { href: '/warehouse/recipes', label: 'Рецептурник', hint: 'Рецепти и съставни структури, себестойност', admin: true, group: 'recipes' },
  { href: '/warehouse/waste-norms', label: 'Фири и добиви', hint: 'Норми за фира и добив: източник, статус, история', admin: true, group: 'recipes' },
  { href: '/warehouse/requests', label: 'Заявки', hint: 'Какво е заявено за поръчка и докъде е стигнало' },
];

export const sectionsFor = (role: 'admin' | 'guest') => WAREHOUSE_SECTIONS.filter((s) => role === 'admin' || !s.admin);
