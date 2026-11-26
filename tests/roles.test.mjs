import test from 'node:test';
import assert from 'node:assert/strict';
import { guestMayAccess, roleForCookie, roleForPassword, roleToken } from '../lib/auth/roles.ts';

const P = { admin: 'admin-pass', guest: 'guest-pass' };

test('admin token keeps the pre-roles derivation, so old sessions stay admin', async () => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('cognexa-v1:admin-pass'));
  const legacy = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('');
  assert.equal(await roleToken('admin', 'admin-pass'), legacy);
  assert.equal(await roleForCookie(legacy, P), 'admin');
});

test('guest and admin tokens differ even for the same password', async () => {
  assert.notEqual(await roleToken('admin', 'x'), await roleToken('guest', 'x'));
});

test('the typed password decides the role', async () => {
  assert.equal(await roleForPassword('admin-pass', P), 'admin');
  assert.equal(await roleForPassword('guest-pass', P), 'guest');
  assert.equal(await roleForPassword('nope', P), null);
  assert.equal(await roleForPassword('', P), null);
});

test('no guest password configured: the guest role does not exist', async () => {
  const onlyAdmin = { admin: 'admin-pass', guest: undefined };
  assert.equal(await roleForPassword('guest-pass', onlyAdmin), null);
  assert.equal(await roleForCookie(await roleToken('guest', 'guest-pass'), onlyAdmin), null);
});

test('guest password equal to admin password grants admin, never two roles', async () => {
  const same = { admin: 'same', guest: 'same' };
  assert.equal(await roleForPassword('same', same), 'admin');
  assert.equal(await roleForCookie(await roleToken('guest', 'same'), same), null);
});

test('no admin password configured: nobody gets in', async () => {
  const none = { admin: undefined, guest: 'guest-pass' };
  assert.equal(await roleForPassword('guest-pass', none), null);
  assert.equal(await roleForCookie(await roleToken('guest', 'guest-pass'), none), null);
});

test('cookies: valid guest, rotated password, garbage', async () => {
  assert.equal(await roleForCookie(await roleToken('guest', 'guest-pass'), P), 'guest');
  assert.equal(await roleForCookie(await roleToken('guest', 'old-guest'), P), null);
  assert.equal(await roleForCookie('garbage', P), null);
  assert.equal(await roleForCookie(undefined, P), null);
});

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
  for (const path of ['/sklad', '/sklad/skladove', '/sklad/nalichnosti', '/sklad/partidi', '/sklad/dostavki', '/sklad/dostavki/cp-1', '/sklad/fakturi', '/sklad/fakturi/inv-1', '/sklad/firmi/cp-1', '/sklad/artikuli'])
    assert.equal(guestMayAccess(path, 'GET'), true, path);
  for (const path of ['/sklad/fakturi/nova', '/sklad/firmi/nova', '/sklad/nalichnosti/izpisvane', '/skladx', '/sklad-admin'])
    assert.equal(guestMayAccess(path, 'GET'), false, path);
  assert.equal(guestMayAccess('/sklad/nalichnosti', 'POST'), false); // server actions / form posts
  assert.equal(guestMayAccess('/api/sklad/extract', 'POST'), false);
});

test('guest may READ the warehouse API (state, receipt files) but never write to it', () => {
  assert.equal(guestMayAccess('/api/sklad/state', 'GET'), true);
  assert.equal(guestMayAccess('/api/sklad/receipts/5f0e3c2a-1b2c-4d5e-8f90-123456789abc/file', 'GET'), true);
  for (const [path, method] of [
    ['/api/sklad/state', 'POST'], ['/api/sklad/warehouses', 'POST'], ['/api/sklad/counterparties', 'POST'],
    ['/api/sklad/articles', 'POST'], ['/api/sklad/issues', 'POST'], ['/api/sklad/receipts', 'POST'],
    ['/api/sklad/extract', 'POST'], ['/api/sklad/receipts', 'GET'], ['/api/sklad/receipts/not-a-uuid/file', 'GET'],
    ['/api/sklad/receipts/5f0e3c2a-1b2c-4d5e-8f90-123456789abc/file', 'DELETE'],
  ]) assert.equal(guestMayAccess(path, method), false, `${method} ${path}`);
});

test('guest may SEND a purchase request, and see the requests page — but never decide one', () => {
  assert.equal(guestMayAccess('/api/sklad/requests', 'POST'), true);
  assert.equal(guestMayAccess('/sklad/zayavki', 'GET'), true);
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(guestMayAccess(`/api/sklad/requests/${id}`, 'PATCH'), false);
  assert.equal(guestMayAccess(`/api/sklad/requests/${id}`, 'POST'), false);
  assert.equal(guestMayAccess('/api/sklad/requests', 'GET'), false, 'the admin badge count stays admin-only');
  // Sending a request opened no other warehouse write.
  for (const p of ['/api/sklad/issues', '/api/sklad/receipts', '/api/sklad/articles', '/api/sklad/warehouses', '/api/sklad/counterparties'])
    assert.equal(guestMayAccess(p, 'POST'), false, p);
});
