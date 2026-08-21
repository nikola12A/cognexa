/**
 * Unit tests for lib/auth/redirect.ts — both halves of the `next` round trip on
 * the password gate.
 *
 * Run via `npm test`, which loads ./tests/ts-resolve.mjs. The module under test
 * imports nothing, so these run with no network, no browser and no server.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildNextParam,
  safeNextPath,
  DEFAULT_POST_LOGIN_PATH,
} from '../lib/auth/redirect.ts';

/* ------------------------------------------------------------------ D-1 --- */

test('DEFAULT_POST_LOGIN_PATH is /chat', () => {
  assert.equal(
    DEFAULT_POST_LOGIN_PATH,
    '/chat',
    'D-1: the post-login default is one exported constant and it is /chat',
  );
});

/* -------------------------------------------------- safeNextPath: accept --- */

const ACCEPTED = [
  { label: 'a bare in-app path', input: '/search' },
  { label: 'a path carrying a percent-encoded Cyrillic query', input: '/search?q=%D1%82%D0%B5%D1%81%D1%82' },
  { label: 'nested segments with two params and a fragment', input: '/a/b/c?x=1&y=2#frag' },
  { label: 'a lone slash', input: '/' },
  { label: 'an at-sign inside a same-origin path', input: '/@notahost' },
];

for (const { label, input } of ACCEPTED) {
  test(`safeNextPath ACCEPTS ${label}: ${JSON.stringify(input)}`, () => {
    assert.equal(
      safeNextPath(input),
      input,
      `${JSON.stringify(input)} is a same-origin relative path and must be returned unchanged`,
    );
  });
}

/* -------------------------------------------------- safeNextPath: refuse --- */

const REFUSED = [
  { label: 'an absolute https URL', input: 'https://evil.com' },
  { label: 'an absolute http URL', input: 'http://evil.com' },
  { label: 'an absolute URL carrying an embedded credential', input: 'https://user:pass@evil.com' },
  { label: 'an absolute URL whose userinfo mimics a trusted host', input: 'https://good.example@evil.com' },
  { label: 'the protocol-relative form', input: '//evil.com' },
  { label: 'the protocol-relative form with a third slash', input: '///evil.com' },
  { label: 'slash then backslash', input: '/\\evil.com' },
  { label: 'two backslashes', input: '\\\\evil.com' },
  { label: 'backslash then slash', input: '\\/evil.com' },
  { label: 'a script-executing scheme in lowercase', input: 'javascript:alert(1)' },
  { label: 'a script-executing scheme in mixed case', input: 'JaVaScRiPt:alert(1)' },
  { label: 'a data URL', input: 'data:text/html,<script>' },
  { label: 'slash, TAB, slash — the tab is discarded while a browser parses', input: '/\t/evil.com' },
  { label: 'slash, LF, slash — the newline is discarded while a browser parses', input: '/\n/evil.com' },
  { label: 'slash, CR, slash — the return is discarded while a browser parses', input: '/\r/evil.com' },
  { label: 'a leading space before the protocol-relative form', input: ' //evil.com' },
  { label: 'a bare word with no leading slash', input: 'search' },
  { label: 'a relative traversal', input: '../admin' },
  { label: 'the empty string', input: '' },
  { label: 'null', input: null },
  { label: 'undefined', input: undefined },
];

for (const { label, input } of REFUSED) {
  test(`safeNextPath REFUSES ${label}: ${JSON.stringify(input)}`, () => {
    assert.equal(
      safeNextPath(input),
      DEFAULT_POST_LOGIN_PATH,
      `${JSON.stringify(input)} must NOT be returned — it got through the same-origin check`,
    );
  });
}

test('the accept and refuse sets cover the documented case counts', () => {
  assert.equal(ACCEPTED.length, 5, 'five accepted shapes are specified');
  assert.equal(REFUSED.length, 21, 'twenty-one hostile inputs are specified');
});

/* ------------------------------------------- safeNextPath: the fallback --- */

test('safeNextPath honours an explicit fallback argument', () => {
  assert.equal(
    safeNextPath('//evil.com', '/documents'),
    '/documents',
    'the fallback is a parameter, not a hardcoded branch',
  );
});

test('an explicit fallback does not weaken the accept rule', () => {
  assert.equal(
    safeNextPath('/search?q=1', '/documents'),
    '/search?q=1',
    'a usable candidate is returned even when a fallback is supplied',
  );
});

/* ------------------------------------------------------- buildNextParam --- */

const BUILT = [
  {
    label: 'a percent-encoded Cyrillic query survives byte for byte',
    pathname: '/search',
    search: '?q=%D1%82%D0%B5%D1%81%D1%82',
    expected: '/search?q=%D1%82%D0%B5%D1%81%D1%82',
  },
  {
    label: 'an empty search yields the bare pathname',
    pathname: '/search',
    search: '',
    expected: '/search',
  },
  {
    label: 'an empty VALUE survives — Next does not strip it',
    pathname: '/search',
    search: '?q=',
    expected: '/search?q=',
  },
  {
    label: 'the router parameter is dropped and the real one kept',
    pathname: '/search',
    search: '?q=a&_rsc=1abc',
    expected: '/search?q=a',
  },
  {
    label: 'a search holding only the router parameter collapses to the pathname',
    pathname: '/search',
    search: '?_rsc=1abc',
    expected: '/search',
  },
  {
    label: 'two ordinary parameters are both carried',
    pathname: '/documents',
    search: '?a=1&b=2',
    expected: '/documents?a=1&b=2',
  },
];

for (const { label, pathname, search, expected } of BUILT) {
  test(`buildNextParam: ${label}`, () => {
    assert.equal(
      buildNextParam(pathname, search),
      expected,
      `buildNextParam(${JSON.stringify(pathname)}, ${JSON.stringify(search)})`,
    );
  });
}

/* ------------------------------------------------------- the round trip --- */

test('the middleware -> login round trip returns the exact original path and query', () => {
  const value = buildNextParam('/search', '?q=%D1%82%D0%B5%D1%81%D1%82');
  const location = `/login?next=${encodeURIComponent(value)}`;

  assert.equal(
    location,
    '/login?next=%2Fsearch%3Fq%3D%25D1%2582%25D0%25B5%25D1%2581%25D1%2582',
    'these are the bytes a human reads in the address bar; %25 is one encode on top of an already-encoded value',
  );

  const readBack = new URLSearchParams(location.slice(location.indexOf('?'))).get('next');
  assert.equal(readBack, '/search?q=%D1%82%D0%B5%D1%81%D1%82', 'one encode, one decode — the pair balances');
  assert.equal(
    safeNextPath(readBack),
    '/search?q=%D1%82%D0%B5%D1%81%D1%82',
    'the value the middleware wrote must survive the validation the login page applies',
  );
});

test('the round trip refuses a hand-crafted off-origin value at the read end', () => {
  const location = `/login?next=${encodeURIComponent('https://evil.com')}`;
  const readBack = new URLSearchParams(location.slice(location.indexOf('?'))).get('next');

  assert.equal(readBack, 'https://evil.com', 'the parameter arrives intact');
  assert.equal(
    safeNextPath(readBack),
    DEFAULT_POST_LOGIN_PATH,
    'a crafted link past the password gate must still land in-app',
  );
});
