/** The warehouse module's sections, shared by the header dropdown and the tabs. */
export const WAREHOUSE_SECTIONS = [
  { href: '/sklad/skladove', label: 'Складове', hint: 'Обекти, видове и разрешени операции' },
  { href: '/sklad/firmi', label: 'Фирми', hint: 'Фирмени данни: ЕИК, ДДС, адрес, банка' },
  { href: '/sklad/dostavchici', label: 'Доставчици', hint: 'Какво ни доставят, количества и цена' },
  { href: '/sklad/fakturi', label: 'Фактури', hint: 'Снимка, файл или ръчно въвеждане' },
] as const;
