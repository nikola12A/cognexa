/** The warehouse module's sections, shared by the header dropdown and the tabs. `admin`: hidden from staff (the server closes them too). */
export const WAREHOUSE_SECTIONS: readonly { href: string; label: string; hint: string; admin?: boolean }[] = [
  { href: '/sklad/skladove', label: 'Складове', hint: 'Обекти, видове и разрешени операции' },
  { href: '/sklad/artikuli', label: 'Артикули', hint: 'Номенклатура: код, баркод, мярка, минимум' },
  { href: '/sklad/nalichnosti', label: 'Наличности', hint: 'Колко има, под минимума, изписване' },
  { href: '/sklad/partidi', label: 'Партиди', hint: 'Срок на годност и изтичащи' },
  { href: '/sklad/firmi', label: 'Фирми', hint: 'Фирмени данни: ЕИК, ДДС, адрес, банка', admin: true },
  { href: '/sklad/dostavki', label: 'Доставки', hint: 'Какво ни е доставено, кога, от кого и на каква цена', admin: true },
  { href: '/sklad/fakturi', label: 'Фактури', hint: 'Снимка, файл или ръчно въвеждане', admin: true },
  { href: '/sklad/zayavki', label: 'Заявки', hint: 'Какво е заявено за поръчка и докъде е стигнало' },
];

export const sectionsFor = (role: 'admin' | 'guest') => WAREHOUSE_SECTIONS.filter((s) => role === 'admin' || !s.admin);
