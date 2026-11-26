/** The warehouse module's sections, shared by the header dropdown and the tabs. */
export const WAREHOUSE_SECTIONS = [
  { href: '/sklad/skladove', label: 'Складове', hint: 'Обекти, видове и разрешени операции' },
  { href: '/sklad/artikuli', label: 'Артикули', hint: 'Номенклатура: код, баркод, мярка, минимум' },
  { href: '/sklad/nalichnosti', label: 'Наличности', hint: 'Колко има, под минимума, изписване' },
  { href: '/sklad/partidi', label: 'Партиди', hint: 'Срок на годност и изтичащи' },
  { href: '/sklad/firmi', label: 'Фирми', hint: 'Фирмени данни: ЕИК, ДДС, адрес, банка' },
  { href: '/sklad/dostavki', label: 'Доставки', hint: 'Какво ни е доставено, кога, от кого и на каква цена' },
  { href: '/sklad/fakturi', label: 'Фактури', hint: 'Снимка, файл или ръчно въвеждане' },
  { href: '/sklad/zayavki', label: 'Заявки', hint: 'Какво е заявено за поръчка и докъде е стигнало' },
] as const;
