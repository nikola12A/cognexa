import type { Database } from '../database.types';

export type EventSupply = Database['public']['Functions']['wh_event_supply']['Returns'][number];
export type EventMaterial = EventSupply & {
  required: number;
  requested: number;
  missing: number;
  proposed: number;
};

export function sofiaDate(now = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Sofia' }).format(now);
}

/** Resolve only unambiguous relative phrases against the date of the input, never a later review. */
export function relativeEventDate(phrase: string | null, base: string): string | null {
  const day = phrase?.toLocaleLowerCase('bg').trim().replace(/^(във|в|за)\s+/, '') ?? '';
  const weekdays = ['неделя', 'понеделник', 'вторник', 'сряда', 'четвъртък', 'петък', 'събота'];
  const date = new Date(base + 'T00:00:00Z');
  const index = weekdays.indexOf(day);
  const delta = index >= 0 ? (index - date.getUTCDay() + 7) % 7 : ['днес', 'утре', 'вдругиден'].indexOf(day);
  if (delta < 0) return null;
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

/** Materials are already combined across all dishes. Count the company minimum once per article.
 * Work in thousandths and round purchases up so a fractional requirement cannot erode the minimum.
 */
export function eventMaterial(s: EventSupply, gross: number, reserve: number): EventMaterial {
  const milli = (n: number) => Math.round(n * 1000);
  const required = Math.ceil(Math.round(gross * 1e6) / 1000);
  const requested = milli(s.pending) + milli(s.ordered);
  const missing = Math.max(0, required + milli(s.minimum) - milli(s.available) - requested);
  // Reserve in basis points. Split the whole and fractional parts to stay within safe integer range.
  const bp = Math.round(reserve * 100);
  const extra = Math.floor(missing / 10000) * bp + Math.ceil((missing % 10000) * bp / 10000);
  return { ...s, required: required / 1000, requested: requested / 1000, missing: missing / 1000,
    proposed: (missing + extra) / 1000 };
}
