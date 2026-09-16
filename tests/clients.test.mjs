import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MESSAGES } from '../lib/rag/messages.ts';
import { createClient, renameClient } from '../lib/rag/store/clients.ts';

/**
 * SCOPE-01 / SCOPE-02 / SCOPE-10. The client store, tested on the two things that can
 * honestly be tested offline: the validation that happens BEFORE any network call, and
 * the structural properties SCOPE-10 turns on.
 *
 * WHY THERE IS NO "creates a client" TEST HERE. `npm run test` runs offline and holds no
 * database credential — the 06-04 precedent (`tests/scope.test.mjs`, deviation 2). A test
 * that opened a Supabase connection would fail on any machine without `.env.local` and
 * would couple a unit suite to a hosted service. The round trips are proved by the plan's
 * live verification and by 06-09's isolation test; what is proved HERE is everything that
 * does not need a row.
 *
 * The source-text assertions at the bottom are not a substitute for behaviour — they are
 * the SCOPE-10 guarantee written as a property no future edit can quietly remove. "A client
 * is archived, never hard-deleted" is a claim about code that DOES NOT EXIST, and the only
 * way to assert the absence of a call is to read the file.
 */

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const CLIENTS_SRC = fs.readFileSync(path.join(REPO_ROOT, 'lib/rag/store/clients.ts'), 'utf8');
const DOCUMENTS_SRC = fs.readFileSync(path.join(REPO_ROOT, 'lib/rag/store/documents.ts'), 'utf8');

// ----------------------------------------------------------------- validation

test('an empty client name is refused BEFORE the tenant is resolved', async () => {
  // The env var is removed for the duration: if validation ran after `resolveTenantId()`
  // this would reject with the CONFIG message instead, and the assertion below would
  // catch it. That is the point — the name check must cost no round trip and no config.
  const saved = process.env.DEFAULT_TENANT_ID;
  delete process.env.DEFAULT_TENANT_ID;
  try {
    await assert.rejects(createClient('   '), (err) => {
      assert.equal(err.message, MESSAGES.clientNameRequired);
      assert.equal(err.code, 'VALIDATION');
      return true;
    });
    await assert.rejects(createClient(''), (err) => err.message === MESSAGES.clientNameRequired);
  } finally {
    if (saved !== undefined) process.env.DEFAULT_TENANT_ID = saved;
  }
});

test('a rename to an empty name is refused the same way', async () => {
  const saved = process.env.DEFAULT_TENANT_ID;
  delete process.env.DEFAULT_TENANT_ID;
  try {
    await assert.rejects(
      renameClient('aaaaaaaa-1111-2222-3333-444444444444', '  \n '),
      (err) => err.message === MESSAGES.clientNameRequired && err.code === 'VALIDATION',
    );
  } finally {
    if (saved !== undefined) process.env.DEFAULT_TENANT_ID = saved;
  }
});

// -------------------------------------------------------------- SCOPE-10 shape

test('SCOPE-10: the client store carries no hard-deletion call at all', () => {
  // Archiving is the only removal this product offers. A `.delete()` in this file would
  // destroy a departed client's row while `documents.client_id` references it with
  // `on delete restrict` — so the database would refuse, and the honest reading is that
  // the call has no legitimate form here. Asserted as an absence because that is what
  // the requirement is.
  assert.ok(
    !/\.delete\s*\(/.test(CLIENTS_SRC),
    'lib/rag/store/clients.ts contains a deletion call — SCOPE-10 says a client is archived, never removed',
  );
});

test('SCOPE-10: archiving stamps a timestamp and restoring clears it', () => {
  assert.match(CLIENTS_SRC, /archived_at: new Date\(\)\.toISOString\(\)/);
  assert.match(CLIENTS_SRC, /archived_at: null/);
});

test('the column list is a single unbroken literal', () => {
  // The Phase 1 scar: supabase-js infers the row type from the literal, and a
  // `+`-concatenated string widens to `string`, collapsing the row type to
  // GenericStringError. Every column list in this directory follows the same rule.
  const line = CLIENTS_SRC.split('\n').find((l) => l.includes('const CLIENT_COLUMNS'));
  assert.ok(line, 'CLIENT_COLUMNS is not declared in lib/rag/store/clients.ts');
  assert.ok(!line.includes('+'), `CLIENT_COLUMNS is concatenated: ${line}`);
  assert.match(line, /'id, tenant_id, name, archived_at, created_at, updated_at'/);
});

test('every read and write in the client store carries the explicit tenant filter', () => {
  // `ragClient()` holds the service-role key and bypasses RLS, so this filter IS the
  // tenancy boundary. Counting it is crude and deliberate: a helper added later without
  // one drops the count and fails here.
  const filters = CLIENTS_SRC.match(/\.eq\('tenant_id', tenantId\)/g) ?? [];
  assert.ok(
    filters.length >= 5,
    `expected at least 5 explicit tenant filters in the client store, found ${filters.length}`,
  );
});

test('select(*) is banned in the client store', () => {
  assert.ok(!/select\('\*'\)/.test(CLIENTS_SRC));
});

// --------------------------------------------------- reassignment lives in documents.ts

test('reassignment lives with the documents table and validates the client first', () => {
  // The one-file-per-table rule (06-04 deviation 4): a write of `documents` lives in
  // documents.ts. The ownership check it calls lives with `clients`, so a client id from
  // another tenant cannot be written onto one of ours even by a caller that skipped the
  // route-level check.
  assert.match(DOCUMENTS_SRC, /export async function assignDocumentClient/);
  assert.match(DOCUMENTS_SRC, /assertClientInTenant/);
});

// ------------------------------------------------------------ the copy contract

test('the frozen shared-tier string is present verbatim', () => {
  // SCOPE-03 freezes this string. It is ALSO the `name` of the sentinel row 0004 seeded,
  // so most surfaces read it out of the data; the key exists for the surfaces that have
  // no row in hand.
  assert.equal(MESSAGES.sharedClientName, 'Общи документи на кантората');
});

test('every Bulgarian string the three wave-6 UI plans need already exists as a key', () => {
  // Landed HERE, in one commit, so those three plans can run in parallel without
  // contending over lib/rag/messages.ts.
  const expected = {
    chatClientFilterLabel: 'Клиент',
    chatScopeBadgeClient: 'Търсено в: {clientName} + общи документи',
    chatScopeBadgeShared: 'Търсено в: Общи документи на кантората',
    clientsNavLink: 'Клиенти',
    clientsTitle: 'Клиенти',
    clientsSubtitle:
      'Организирайте документите по клиент, за да може един въпрос да достига само до неговите файлове.',
    clientsAddCta: 'Добави клиент',
    clientsNamePlaceholder: 'Име на клиента',
    clientsSave: 'Запази',
    clientsCancel: 'Отказ',
    clientsRename: 'Преименувай',
    clientsArchive: 'Архивирай',
    clientsArchiveConfirm: 'Да архивирам ли „{clientName}“? Документите остават.',
    clientsArchiveYes: 'Да, архивирай',
    clientsArchiveNo: 'Отказ',
    clientsArchivedBadge: 'Архивиран',
    clientsRestore: 'Възстанови',
    clientsDocumentCount: '{n} документа',
    clientsNoDocuments: 'Няма документи',
    clientsEmptyHeading: 'Все още няма клиенти',
    clientsEmptyBody:
      'Добавете първия клиент, за да разпределите документите по фирми. Дотогава всичко живее в „Общи документи на кантората“.',
    clientsSavingBusy: 'Запазване…',
    clientsArchivingBusy: 'Архивиране…',
    clientsRestoringBusy: 'Възстановяване…',
    clientNameRequired: 'Въведете име на клиента.',
    clientNameDuplicate: 'Вече има клиент с това име. Изберете друго.',
    clientSaveFailed: 'Клиентът не можа да бъде запазен. Опитайте пак след малко.',
    clientArchiveFailed: 'Клиентът не можа да бъде архивиран. Опитайте пак след малко.',
    clientListFailed: 'Списъкът с клиенти не можа да бъде зареден. Презаредете страницата.',
    documentReassignFailed: 'Документът не можа да бъде преместен. Опитайте пак.',
    documentsClientFilterLabel: 'Клиент',
    documentsClientFilterAll: 'Всички клиенти',
    uploadClientLabel: 'Клиент',
    uploadClientHelper: 'Изберете клиент преди да качите файла. Може да го смените и после.',
    documentRowClientAriaLabel: 'Клиент на {documentTitle}',
    documentRowClientSaving: 'Запазване…',
  };

  for (const [key, value] of Object.entries(expected)) {
    assert.equal(MESSAGES[key], value, `MESSAGES.${key} does not match the UI spec verbatim`);
  }
});
