/** Scaling a structure to a desired output quantity. Pure. */

export function scaleFactor(outputQty: number, desiredQty: number): number {
  if (!Number.isFinite(outputQty) || outputQty <= 0) throw new Error('Добивът на структурата трябва да е положително число.');
  if (!Number.isFinite(desiredQty) || desiredQty <= 0) throw new Error('Желаното количество трябва да е положително число.');
  return desiredQty / outputQty;
}

/** Round to 6 decimals — enough for grams of a kilogram, without float noise like 0.30000000000000004. */
export function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

const QTY = new Intl.NumberFormat('bg-BG', { maximumFractionDigits: 6 });

/** Bulgarian quantity: decimal comma, at most 6 decimals, trailing zeros trimmed. */
export function formatQty6(x: number): string {
  const s = QTY.format(round6(x));
  return s === '-0' ? '0' : s;
}
