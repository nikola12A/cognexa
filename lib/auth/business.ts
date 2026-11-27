/** Kinds of business offered at registration. Shared by the form and the API. */
export const BUSINESS_TYPES = ['Ресторант', 'Аптека', 'Магазин', 'Склад / търговия на едро', 'Производство', 'Услуги', 'Друго'] as const;
export type BusinessType = (typeof BUSINESS_TYPES)[number];
