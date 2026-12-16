import test from 'node:test';
import assert from 'node:assert/strict';
import { guestMayAccess } from '../lib/auth/roles.ts';


test('guest may open the chat and search pages, and ask and search', () => {
  for (const [path, method] of [
    ['/', 'GET'], ['/chat', 'GET'], ['/chat/', 'GET'], ['/search', 'GET'],
    ['/api/chat', 'POST'], ['/api/search', 'post'], ['/api/auth/logout', 'POST'],
  ]) assert.equal(guestMayAccess(path, method), true, `${method} ${path}`);
});

test('guest may NOT manage documents or clients', () => {
  for (const [path, method] of [
    ['/documents', 'GET'], ['/documents/abc', 'GET'], ['/clients', 'GET'],
    ['/api/documents', 'GET'], ['/api/documents/upload-url', 'POST'],
    ['/api/documents/abc', 'PATCH'], ['/api/documents/abc', 'DELETE'],
    ['/api/documents/abc/process', 'POST'], ['/api/clients', 'GET'], ['/api/clients', 'POST'],
    ['/api/clients/abc', 'PATCH'], ['/api/chat', 'GET'], ['/api/chat/x', 'POST'],
    ['/some-future-page', 'GET'],
  ]) assert.equal(guestMayAccess(path, method), false, `${method} ${path}`);
});

test('guest may VIEW the warehouse module but not open its editing screens or APIs', () => {
  for (const path of ['/warehouse', '/warehouse/locations', '/warehouse/stock', '/warehouse/batches', '/warehouse/products', '/warehouse/requests'])
    assert.equal(guestMayAccess(path, 'GET'), true, path);
  for (const path of ['/warehouse/invoices/new', '/warehouse/suppliers/new', '/warehouse/stock/issue', '/warehousex', '/warehouse-admin'])
    assert.equal(guestMayAccess(path, 'GET'), false, path);
  assert.equal(guestMayAccess('/warehouse/stock', 'POST'), false); // server actions / form posts
  assert.equal(guestMayAccess('/api/warehouse/extract', 'POST'), false);
});

test('guest may READ the warehouse API (state, receipt files) but never write to it', () => {
  assert.equal(guestMayAccess('/api/warehouse/state', 'GET'), true);
  // Invoice originals are purchasing data: admin-only since 2026-11-27.
  assert.equal(guestMayAccess('/api/warehouse/receipts/5f0e3c2a-1b2c-4d5e-8f90-123456789abc/file', 'GET'), false);
  for (const [path, method] of [
    ['/api/warehouse/state', 'POST'], ['/api/warehouse/warehouses', 'POST'], ['/api/warehouse/counterparties', 'POST'],
    ['/api/warehouse/articles', 'POST'], ['/api/warehouse/issues', 'POST'], ['/api/warehouse/receipts', 'POST'],
    ['/api/warehouse/extract', 'POST'], ['/api/warehouse/receipts', 'GET'], ['/api/warehouse/receipts/not-a-uuid/file', 'GET'],
    ['/api/warehouse/receipts/5f0e3c2a-1b2c-4d5e-8f90-123456789abc/file', 'DELETE'],
  ]) assert.equal(guestMayAccess(path, method), false, `${method} ${path}`);
});

test('guest may SEND a purchase request, and see the requests page — but never decide one', () => {
  assert.equal(guestMayAccess('/api/warehouse/requests', 'POST'), true);
  assert.equal(guestMayAccess('/warehouse/requests', 'GET'), true);
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(guestMayAccess(`/api/warehouse/requests/${id}`, 'PATCH'), false);
  assert.equal(guestMayAccess(`/api/warehouse/requests/${id}`, 'POST'), false);
  assert.equal(guestMayAccess('/api/warehouse/requests', 'GET'), false, 'the admin badge count stays admin-only');
  // Sending a request opened no other warehouse write.
  for (const p of ['/api/warehouse/issues', '/api/warehouse/receipts', '/api/warehouse/articles', '/api/warehouse/warehouses', '/api/warehouse/counterparties'])
    assert.equal(guestMayAccess(p, 'POST'), false, p);
});

test('English addresses: staff may correct or withdraw a pending request, nothing else that writes; edit screens stay closed', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(guestMayAccess(`/api/warehouse/requests/${id}`, 'PUT'), true);
  assert.equal(guestMayAccess(`/api/warehouse/requests/${id}`, 'DELETE'), true);
  assert.equal(guestMayAccess(`/api/warehouse/requests/${id}`, 'PATCH'), false, 'deciding stays admin-only');
  for (const [p, m] of [[`/api/warehouse/warehouses/${id}`, 'PATCH'], [`/api/warehouse/articles/${id}`, 'PATCH'], [`/api/warehouse/counterparties/${id}`, 'PATCH'], [`/api/warehouse/receipts/${id}`, 'PUT'], [`/api/warehouse/receipts/${id}`, 'DELETE'], [`/api/warehouse/issues/${id}`, 'DELETE']])
    assert.equal(guestMayAccess(p, m), false, `${m} ${p}`);
  for (const p of [`/warehouse/suppliers/${id}/edit`, `/warehouse/invoices/${id}/edit`, '/warehouse/invoices/new', '/warehouse/stock/issue', '/team', '/platform', '/billing'])
    assert.equal(guestMayAccess(p, 'GET'), false, p);
  for (const p of ['/warehouse/stock', '/warehouse/products', '/warehouse/batches', '/warehouse/locations', '/warehouse/requests'])
    assert.equal(guestMayAccess(p, 'GET'), true, p);
});

test('recipe book (Module 2): staff may not open the pages or the API, and see no nav link', async () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  for (const [p, m] of [
    ['/warehouse/recipes', 'GET'], [`/warehouse/recipes/${id}`, 'GET'],
    ['/api/warehouse/recipes', 'GET'], ['/api/warehouse/recipes', 'POST'],
    [`/api/warehouse/recipes/${id}`, 'GET'], [`/api/warehouse/recipes/${id}`, 'PUT'], [`/api/warehouse/recipes/${id}`, 'DELETE'],
  ]) assert.equal(guestMayAccess(p, m), false, `${m} ${p}`);
  const { sectionsFor } = await import('../components/warehouse/sections.ts');
  assert.ok(!sectionsFor('guest').some((s) => s.href === '/warehouse/recipes'));
  assert.ok(sectionsFor('admin').some((s) => s.href === '/warehouse/recipes'));
});

test('waste / yield norms (Module 2, stage 2): staff may not open the page, the API or the profile, and see no nav link', async () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  for (const [p, m] of [
    ['/warehouse/waste-norms', 'GET'],
    ['/api/warehouse/waste-norms', 'GET'], ['/api/warehouse/waste-norms', 'POST'],
    [`/api/warehouse/waste-norms/${id}`, 'GET'], [`/api/warehouse/waste-norms/${id}`, 'PUT'],
    ['/api/warehouse/profile', 'GET'], ['/api/warehouse/profile', 'PUT'],
  ]) assert.equal(guestMayAccess(p, m), false, `${m} ${p}`);
  const { sectionsFor } = await import('../components/warehouse/sections.ts');
  assert.ok(!sectionsFor('guest').some((s) => s.href === '/warehouse/waste-norms'));
  assert.ok(sectionsFor('admin').some((s) => s.href === '/warehouse/waste-norms'));
});

test('recipe versions, calculations, reports and planned vs actual (Module 2, stage 3): staff are refused everywhere', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  for (const [p, m] of [
    [`/warehouse/recipes/${id}/actual`, 'GET'], [`/warehouse/recipes/${id}/print`, 'GET'],
    [`/api/warehouse/recipes/${id}/history`, 'GET'],
    [`/api/warehouse/recipes/${id}/calculations`, 'GET'], [`/api/warehouse/recipes/${id}/calculations`, 'POST'],
    [`/api/warehouse/recipes/${id}/planned-actual`, 'GET'],
  ]) assert.equal(guestMayAccess(p, m), false, `${m} ${p}`);
});

test('Входяща кутия (automation stage 1): staff may not open the page or any inbox / price-impact API; admin unaffected', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  for (const [p, m] of [
    ['/inbox', 'GET'], ['/inbox/', 'GET'],
    ['/api/warehouse/inbox', 'GET'], ['/api/warehouse/inbox', 'POST'],
    ['/api/warehouse/inbox/upload-url', 'POST'],
    [`/api/warehouse/inbox/${id}`, 'GET'], [`/api/warehouse/inbox/${id}`, 'PATCH'],
    [`/api/warehouse/inbox/${id}/file`, 'GET'],
    [`/api/warehouse/receipts/${id}/impact`, 'GET'],
    ['/api/warehouse/recipes/price-changes', 'GET'],
  ]) assert.equal(guestMayAccess(p, m), false, `${m} ${p}`);
});

test('Събития: staff cannot review, preview or confirm an event', () => {
  const path = '/inbox/0f8fad5b-d9cb-469f-a165-70867728950e/event';
  for (const p of [path, path + '/', '/api/warehouse' + path, '/api/warehouse' + path + '/preview'])
    for (const m of ['GET', 'POST']) assert.equal(guestMayAccess(p, m), false, m + ' ' + p);
});

test('Продажби (automation stage 2): staff may not open the sales review page or its APIs', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  for (const [p, m] of [
    [`/inbox/${id}/sales`, 'GET'], [`/inbox/${id}/sales/`, 'GET'],
    [`/api/warehouse/inbox/${id}/sales`, 'GET'], [`/api/warehouse/inbox/${id}/sales`, 'POST'],
    [`/api/warehouse/inbox/${id}/sales/preview`, 'POST'],
  ]) assert.equal(guestMayAccess(p, m), false, `${m} ${p}`);
});
