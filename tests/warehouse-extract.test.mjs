import test from 'node:test';
import assert from 'node:assert/strict';
import { normaliseExtraction } from '../lib/warehouse/extract/schema.ts';
import { matchArticle, matchSupplier, nameSimilarity, normaliseUnit } from '../lib/warehouse/match.ts';
import { DEMO_ARTICLES, DEMO_COUNTERPARTIES } from '../lib/warehouse/demo-data.ts';

const base = {
  documentType: 'invoice', number: ' 0000004700 ', date: '2026-11-25', dueDate: '2026-02-30',
  supplier: { name: 'Балкан Фреш ООД', eik: 'BG 115000002', vatNumber: 'bg115000002', city: null, address: null, iban: 'bg80 bnbg 9661 1020 3456 78' },
  currency: 'EUR', vatRate: 20,
  lines: [
    { name: 'Мляко прясно 3% 1л', quantity: 100, unit: 'бр', unitPriceNet: null, lineTotalNet: 115, barcode: null, batch: ' М-1125 ', expiryDate: '2026-12-05' },
    { name: '', quantity: 3, unit: null, unitPriceNet: 1, lineTotalNet: null, barcode: null, batch: null, expiryDate: null },
    { name: 'Сирене краве', quantity: 0, unit: 'кг', unitPriceNet: 6.8, lineTotalNet: null, barcode: null, batch: null, expiryDate: 'не се чете' },
  ],
  totals: { net: 115, vat: 23, gross: 138 },
  warnings: [],
};

test('normalisation: impossible dates become null, ЕИК reduced to its digits', () => {
  const d = normaliseExtraction(base);
  assert.equal(d.number, '0000004700');
  assert.equal(d.date, '2026-11-25');
  assert.equal(d.dueDate, null); // 30 February
  assert.equal(d.supplier.eik, '115000002'); // 'BG 115000002' → its 9 digits
});

test('normalisation: ЕИК with a BG prefix keeps its 9 digits', () => {
  const d = normaliseExtraction({ ...base, supplier: { ...base.supplier, eik: '115000002' } });
  assert.equal(d.supplier.eik, '115000002');
  assert.equal(d.supplier.vatNumber, 'BG115000002');
  assert.equal(d.supplier.iban, 'BG80BNBG96611020345678');
});

test('normalisation: unit price derived from the line total; nameless and zero-quantity lines dropped with warnings', () => {
  const d = normaliseExtraction(base);
  assert.equal(d.lines.length, 1);
  assert.equal(d.lines[0].unitPriceNet, 1.15);
  assert.equal(d.lines[0].batch, 'М-1125');
  assert.equal(d.warnings.filter((w) => w.startsWith('Ред')).length, 2);
});

test('normalisation: line sum checked against the printed net total', () => {
  const d = normaliseExtraction({ ...base, totals: { net: 200, vat: 40, gross: 240 } });
  assert.ok(d.warnings.some((w) => w.includes('не съвпада')));
  const ok = normaliseExtraction(base);
  assert.ok(!ok.warnings.some((w) => w.includes('не съвпада')));
});

test('normalisation: unusual VAT rate is not silently replaced', () => {
  const d = normaliseExtraction({ ...base, vatRate: 18 });
  assert.equal(d.vatRate, null);
  assert.ok(d.warnings.some((w) => w.includes('18%')));
});

test('supplier is matched by ЕИК, by the digits of a VAT number, or by name without legal form', () => {
  assert.equal(matchSupplier({ name: 'нещо', eik: '115000002', vatNumber: null }, DEMO_COUNTERPARTIES)?.id, 'cp-1');
  assert.equal(matchSupplier({ name: null, eik: null, vatNumber: 'BG204000003' }, DEMO_COUNTERPARTIES)?.id, 'cp-2');
  assert.equal(matchSupplier({ name: '„Тракия Агро Трейд" ЕООД', eik: null, vatNumber: null }, DEMO_COUNTERPARTIES)?.id, 'cp-2');
  assert.equal(matchSupplier({ name: 'Непозната Фирма ООД', eik: '999999999', vatNumber: null }, DEMO_COUNTERPARTIES), null);
  // Cyrillic legal form is stripped (a plain \b is ASCII-only): „Балкан Фреш" = „Балкан Фреш ООД".
  assert.equal(matchSupplier({ name: 'Балкан Фреш', eik: null, vatNumber: null }, DEMO_COUNTERPARTIES)?.name, 'Балкан Фреш ООД');
});

test('articles are matched by barcode first, then by name similarity', () => {
  assert.equal(matchArticle({ name: 'каквото и да е', barcode: '2000000000022' }, DEMO_ARTICLES)?.article.id, 'art-2');
  assert.equal(matchArticle({ name: 'Мляко прясно 3% 1л', barcode: null }, DEMO_ARTICLES)?.article.id, 'art-1');
  assert.equal(matchArticle({ name: 'КИСЕЛО МЛЯКО 2% 400г', barcode: null }, DEMO_ARTICLES)?.article.id, 'art-4');
  assert.equal(matchArticle({ name: 'Брашно тип 500 25 кг', barcode: null }, DEMO_ARTICLES)?.article.id, 'art-5');
});

test('an unknown product is NOT force-matched to the closest article', () => {
  assert.equal(matchArticle({ name: 'Масло краве 82% 125г', barcode: null }, DEMO_ARTICLES), null);
  assert.equal(matchArticle({ name: 'Шоколад млечен 100 г', barcode: null }, DEMO_ARTICLES), null);
});

test('similar but different dairy products stay apart', () => {
  // „Мляко прясно" vs „Кисело мляко": sharing „мляко" must not be enough.
  assert.ok(nameSimilarity('Кисело мляко 2%, 400 г', 'Мляко прясно 3%, 1 л') < 0.6);
});

test('printed units map onto our units', () => {
  assert.equal(normaliseUnit('КГ.'), 'кг');
  assert.equal(normaliseUnit('kg'), 'кг');
  assert.equal(normaliseUnit('бр'), 'бр.');
  assert.equal(normaliseUnit(null), 'бр.');
  assert.equal(normaliseUnit('чув.'), 'чувал');
});
