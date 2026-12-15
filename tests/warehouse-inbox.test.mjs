import test from 'node:test';
import assert from 'node:assert/strict';
import {
  statusForKind, canSetKind, canReject, isTenantInboxPath, inboxStoragePath, classifyInputKind,
  UNSUPPORTED_OFFICE_MESSAGE, INBOX_KINDS, KIND_LABELS, STATUS_LABELS, NEXT_STAGE_MESSAGES, INBOX_STATUSES,
} from '../lib/warehouse/inbox.ts';
import { normaliseClassification, NO_LINES_WARNING, InboxClassificationSchema } from '../lib/warehouse/extract/inbox-schema.ts';

const T = '00000000-0000-0000-0000-000000000001';
const U = '3f2b1c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

test('statusForKind', () => {
  assert.equal(statusForKind('invoice'), 'awaiting_confirmation');
  for (const k of ['sales', 'event_order', 'recipe', 'other_document']) assert.equal(statusForKind(k), 'awaiting_stage');
  assert.equal(statusForKind('unclear'), 'new');
});

test('canSetKind / canReject only on open items', () => {
  for (const s of ['new', 'awaiting_stage', 'awaiting_confirmation']) {
    assert.equal(canSetKind(s), true);
    assert.equal(canReject(s), true);
  }
  for (const s of ['confirmed', 'rejected']) {
    assert.equal(canSetKind(s), false);
    assert.equal(canReject(s), false);
  }
});

test('every kind and status has a Bulgarian label and a next-stage message', () => {
  for (const k of INBOX_KINDS) { assert.ok(KIND_LABELS[k]); assert.ok(NEXT_STAGE_MESSAGES[k].text); }
  for (const s of INBOX_STATUSES) assert.ok(STATUS_LABELS[s]);
  assert.equal(NEXT_STAGE_MESSAGES.other_document.href, '/documents');
  assert.equal(NEXT_STAGE_MESSAGES.recipe.href, '/warehouse/recipes');
});

test('isTenantInboxPath', () => {
  assert.equal(isTenantInboxPath(T, `${T}/inbox/${U}/name.pdf`), true);
  assert.equal(isTenantInboxPath(T, inboxStoragePath(T, U, 'Фактура № 1.jpg')), true);
  assert.equal(isTenantInboxPath(T, `11111111-1111-1111-1111-111111111111/inbox/${U}/name.pdf`), false);
  assert.equal(isTenantInboxPath(T, `${T}/inbox/${U}/../x.pdf`), false);
  assert.equal(isTenantInboxPath(T, `${T}/inbox/../${U}/x.pdf`), false);
  assert.equal(isTenantInboxPath(T, `${T}/inbox/name.pdf`), false);
  assert.equal(isTenantInboxPath(T, `${T}/inbox/not-a-uuid/name.pdf`), false);
  assert.equal(isTenantInboxPath(T, `/${T}/inbox/${U}/name.pdf`), false);
  assert.equal(isTenantInboxPath(T, `${T}/${U}/name.pdf`), false);
  assert.equal(isTenantInboxPath(T, `${T}/inbox/${U}/a/b.pdf`), false);
});

test('inboxStoragePath: safe name, last 80 chars', () => {
  const p = inboxStoragePath(T, U, `${'x'.repeat(100)} 1.pdf`);
  const name = p.split('/').pop();
  assert.equal(name.length, 80);
  assert.ok(name.endsWith('_1.pdf'));
});

const doc = {
  documentType: 'invoice', number: null, date: null, dueDate: null,
  supplier: { name: ' Балкан Фреш ', eik: null, vatNumber: null, city: null, address: null, iban: null },
  currency: 'EUR', vatRate: null,
  lines: [{ name: 'Кисело мляко', quantity: 60, unit: 'бр.', unitPriceNet: 0.95, lineTotalNet: null, barcode: null, batch: null, expiryDate: null }],
  totals: { net: null, vat: null, gross: null },
  warnings: [],
};

test('normaliseClassification', () => {
  const inv = normaliseClassification({ kind: 'invoice', confidence: 'high', title: ' Балкан Фреш ', reason: 'доставка', invoice: doc });
  assert.equal(inv.kind, 'invoice');
  assert.equal(inv.invoice.supplier.name, 'Балкан Фреш');
  assert.equal(inv.invoice.lines[0].lineTotalNet, 57); // normaliseExtraction ran
  assert.equal(inv.invoice.number, null); // never invented
  assert.equal(inv.title, 'Балкан Фреш');

  const low = normaliseClassification({ kind: 'invoice', confidence: 'low', title: 't', reason: 'r', invoice: doc });
  assert.equal(low.kind, 'unclear');
  assert.equal(low.aiKind, 'invoice');
  assert.equal(low.invoice, null);

  const sales = normaliseClassification({ kind: 'sales', confidence: 'high', title: 't', reason: 'r', invoice: doc });
  assert.equal(sales.invoice, null);

  const empty = normaliseClassification({ kind: 'invoice', confidence: 'medium', title: 't', reason: 'r', invoice: null });
  assert.equal(empty.kind, 'invoice');
  assert.deepEqual(empty.warnings, [NO_LINES_WARNING]);
  assert.equal(NO_LINES_WARNING, 'Не успях да прочета редовете — попълнете ръчно.');
});

test('the classification schema accepts a valid model output', () => {
  assert.ok(InboxClassificationSchema.safeParse({ kind: 'recipe', confidence: 'medium', title: 't', reason: 'r', invoice: null }).success);
  assert.ok(!InboxClassificationSchema.safeParse({ kind: 'bogus', confidence: 'medium', title: 't', reason: 'r', invoice: null }).success);
});

test('classifyInputKind', () => {
  assert.deepEqual(classifyInputKind('image/jpeg', 'a.jpg', 1000), { ok: true, kind: 'file', mediaType: 'image/jpeg' });
  assert.equal(classifyInputKind('application/pdf', 'a.pdf', 1000).kind, 'file');
  assert.equal(classifyInputKind('', 'a.PDF', 1000).kind, 'file');
  assert.equal(classifyInputKind('text/plain', 'a.txt', 1000).kind, 'text-file');
  assert.equal(classifyInputKind('', 'sales.csv', 1000).kind, 'text-file');
  const docx = classifyInputKind('application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'a.docx', 1000);
  assert.equal(docx.ok, false);
  assert.equal(docx.status, 415);
  assert.equal(docx.message, UNSUPPORTED_OFFICE_MESSAGE);
  assert.equal(classifyInputKind('', 'book.xlsx', 10).message, UNSUPPORTED_OFFICE_MESSAGE);
  assert.equal(classifyInputKind('application/zip', 'a.zip', 10).status, 415);
  assert.equal(classifyInputKind('application/pdf', 'a.pdf', 21 * 1024 * 1024).status, 413);
  assert.equal(classifyInputKind('text/plain', 'a.txt', 201 * 1024).status, 413);
  assert.equal(classifyInputKind('text/plain', 'a.txt', 200 * 1024).ok, true);
});
