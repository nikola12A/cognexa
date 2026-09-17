/**
 * Unit tests for lib/rag/citations.ts — the ordinal map that is the phase's
 * hallucination guard.
 *
 * ARCHITECTURE "Citations End-to-End" states the rule this file exists to prove:
 * the identifier that travels the whole way is `chunks.id`, and the MODEL only ever
 * sees an ordinal. A mangled uuid is an unresolvable citation; an ordinal outside
 * 1..N is trivially detectable, which is what lets an unmatched `[9]` degrade to
 * plain text instead of a broken link.
 *
 * Everything here is pure — no API key, no network, no database.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { buildCitations, extractCitedOrdinals } from '../lib/rag/citations.ts';

// --- Fixtures ----------------------------------------------------------------
// Realistic values: a Bulgarian PDF chunk with pages and a heading path, a second
// PDF chunk, and a Markdown chunk — which has neither pages nor a heading path,
// the DOCX/TXT/MD case.
//
// SINCE 06-08 the fixture is deliberately MIXED-TIER: the first two chunks belong to
// a client and the third to the firm-wide shared row. That is what a client-scoped
// search actually returns — `resolveScopeIds` resolves a client selection to the
// client AND the shared tier — so a fixture where every chunk shared one owner would
// pass while the mapper dropped the field on all but the first.

/** @returns {import('../lib/rag/retrieve/types.ts').RetrievedChunk[]} */
function chunks() {
  return [
    {
      chunkId: '9c81f0e2-1f4a-4d1e-9a2b-7f0c5d3e8a11',
      documentId: '11111111-2222-3333-4444-555555555555',
      documentTitle: 'Приложение 6',
      clientId: 'aaaa1111-bbbb-2222-cccc-333333333333',
      clientName: 'ЕТ Иванов',
      chunkIndex: 37,
      content:
        'Срокът на настоящия договор е 12 (дванадесет) месеца, считано от датата на подписването му.',
      headingPath: 'Раздел II > Срок на договора',
      pageFrom: 3,
      pageTo: 3,
      similarity: 0.4812,
      lexicalRank: 2,
      lexicalScore: 0.0914,
      semanticRank: 1,
      fusedScore: 0.0325,
    },
    {
      chunkId: '2b7d9a44-8c1e-4b60-9f33-a0d21e6b7c02',
      documentId: '11111111-2222-3333-4444-555555555555',
      documentTitle: 'Приложение 6',
      clientId: 'aaaa1111-bbbb-2222-cccc-333333333333',
      clientName: 'ЕТ Иванов',
      chunkIndex: 41,
      content: 'Плащането се извършва месечно, до 10-о число на следващия месец.',
      headingPath: null,
      pageFrom: 4,
      pageTo: 5,
      similarity: 0.3908,
      // The lexical-only case: no vector rank, and therefore no similarity either.
      // It is here so the assertions below run against the shape 05-10 actually
      // produces rather than against a pre-fusion one.
      lexicalRank: 1,
      lexicalScore: 0.1220,
      semanticRank: null,
      fusedScore: 0.0164,
    },
    {
      chunkId: 'f4a0c611-3e55-49aa-8d7c-6b2e10f9d4c3',
      documentId: '66666666-7777-8888-9999-000000000000',
      documentTitle: 'service-agreement.md',
      // The firm-wide tier, which is a real client row and carries a real name — not
      // a null and not an empty string, which is why no component special-cases it.
      clientId: 'ffff9999-eeee-8888-dddd-777777777777',
      clientName: 'Общи документи на кантората',
      chunkIndex: 2,
      content: 'The Provider shall deliver the Services in accordance with Schedule 1.',
      headingPath: null,
      pageFrom: null, // Markdown has no pages at all
      pageTo: null,
      similarity: 0.2211,
      lexicalRank: null,
      lexicalScore: null,
      semanticRank: 4,
      fusedScore: 0.0156,
    },
  ];
}

// --- buildCitations ----------------------------------------------------------

test('buildCitations returns an empty array for no chunks', () => {
  assert.deepEqual(buildCitations([]), []);
});

test('buildCitations assigns 1-based ordinals in retrieval-rank order', () => {
  const citations = buildCitations(chunks());
  assert.deepEqual(
    citations.map((c) => c.ordinal),
    [1, 2, 3],
  );
});

test('every ordinal maps back to exactly one chunks.id, positionally', () => {
  // The round trip ARCHITECTURE "Citations End-to-End" depends on: citations[n-1]
  // is always the chunk the model was shown as excerpt n.
  const input = chunks();
  const citations = buildCitations(input);
  for (let i = 0; i < input.length; i += 1) {
    assert.equal(citations[i].chunkId, input[i].chunkId);
    assert.equal(citations[i].ordinal, i + 1);
  }
  // Stated separately because it is the assertion the plan names.
  assert.equal(citations[2].chunkId, input[2].chunkId);
  // And the uuids are genuinely distinct, so a positional bug could not pass above.
  assert.equal(new Set(citations.map((c) => c.chunkId)).size, 3);
});

test('buildCitations carries the FULL chunks.content as the snippet', () => {
  const input = chunks();
  const citations = buildCitations(input);
  for (let i = 0; i < input.length; i += 1) {
    assert.equal(citations[i].snippet, input[i].content);
  }
  // Truncation is a client concern (CITATION_SNIPPET_MAX_CHARS in the chip), so
  // nothing here may shorten the text — the expansion must need no second request.
  const long = [{ ...input[0], content: 'а'.repeat(4000) }];
  assert.equal(buildCitations(long)[0].snippet.length, 4000);
});

test('a Citation carries no retrieval score, at runtime as well as in the type', () => {
  // REQUIREMENTS Out of Scope bans numeric confidence in the product, and the
  // scores are not comparable across question languages. The property must be
  // absent, not merely undefined — a spread of RetrievedChunk would pass an
  // `=== undefined` check and fail this one.
  //
  // STRENGTHENED IN 05-10. The spread source gained FOUR more score-shaped fields when
  // retrieval became hybrid — lexicalRank, lexicalScore, semanticRank, fusedScore — and
  // a `{...chunk}` spread would carry every one of them into the model's view of a
  // citation. Naming them individually is deliberate: the loop below would still pass on
  // a fifth field nobody listed, so the final assertion pins the key set exactly.
  //
  // NAMED LITERALLY IN 05-11, in addition to the loop and not instead of it. The loop
  // reads its keys from an array, so no reader — and no grep — can see from the assertion
  // itself WHICH fields are forbidden, and a key deleted from that array silently removes
  // a check. `fusedScore` is the one that matters most: /search now displays it to the
  // BUILDER, one import away from a component that renders to a CUSTOMER, and the standing
  // v1.0 decision is that no retrieval number is ever shown to an end user. These three
  // lines are the assertion that survives somebody "tidying" the array.
  const scoreShaped = ['similarity', 'score', 'lexicalRank', 'lexicalScore', 'semanticRank', 'fusedScore'];
  for (const c of buildCitations(chunks())) {
    assert.equal('similarity' in c, false, 'Citation must not carry similarity');
    assert.equal('lexicalScore' in c, false, 'Citation must not carry lexicalScore');
    assert.equal('fusedScore' in c, false, 'Citation must not carry fusedScore');
    for (const key of scoreShaped) {
      assert.equal(key in c, false, `Citation must not carry ${key}`);
    }
    assert.deepEqual(Object.keys(c).sort(), [
      'chunkId',
      'chunkIndex',
      // SCOPE-13, added in 06-08. Pinned here deliberately: this exact-key assertion
      // is what stops a `{...chunk}` spread ever being "simplified" into this mapper,
      // and a new field must be added on purpose rather than by arriving.
      'clientId',
      'clientName',
      'documentId',
      'documentTitle',
      'headingPath',
      'ordinal',
      'pageFrom',
      'pageTo',
      'snippet',
    ]);
  }
});

test('buildCitations carries the owning client onto every citation (SCOPE-13)', () => {
  // The key-set assertion above proves the fields EXIST. This one proves they carry
  // the right VALUES, per chunk — the two are different bugs, and swapping the chip's
  // client name for its neighbour's is the one that ships silently.
  const input = chunks();
  const citations = buildCitations(input);
  for (let i = 0; i < input.length; i += 1) {
    assert.equal(citations[i].clientId, input[i].clientId);
    assert.equal(citations[i].clientName, input[i].clientName);
  }
  // The mixed-tier shape stated explicitly: two clients across three chunks, which is
  // what a client-scoped search returns once the shared tier is folded in.
  assert.equal(citations[0].clientName, 'ЕТ Иванов');
  assert.equal(citations[1].clientName, 'ЕТ Иванов');
  assert.equal(citations[2].clientName, 'Общи документи на кантората');
  assert.equal(new Set(citations.map((c) => c.clientId)).size, 2);
  // The firm-wide tier is a real named row, never an absence — a chip must never have
  // to render "no client" for a document that has one.
  for (const c of citations) {
    assert.equal(typeof c.clientName, 'string');
    assert.ok(c.clientName.length > 0, 'a citation must always name an owning client');
  }
});

test('buildCitations preserves null page and heading fields', () => {
  const citations = buildCitations(chunks());
  assert.equal(citations[0].headingPath, 'Раздел II > Срок на договора');
  assert.equal(citations[1].headingPath, null);
  assert.equal(citations[2].pageFrom, null);
  assert.equal(citations[2].pageTo, null);
  assert.equal(citations[1].pageFrom, 4);
  assert.equal(citations[1].pageTo, 5);
  assert.equal(citations[0].chunkIndex, 37);
  assert.equal(citations[2].documentTitle, 'service-agreement.md');
});

// --- extractCitedOrdinals ----------------------------------------------------

test('extractCitedOrdinals finds the ordinals a Bulgarian answer actually cites', () => {
  assert.deepEqual(
    extractCitedOrdinals('Срокът е 12 месеца [1], плащането е месечно [2].', [1, 2, 3]),
    [1, 2],
  );
});

test('extractCitedOrdinals drops an ordinal that does not exist', () => {
  // The hallucination guard. `[9]` against two retrieved excerpts is not a citation.
  assert.deepEqual(extractCitedOrdinals('Няма клауза [9].', [1, 2]), []);
  assert.deepEqual(extractCitedOrdinals('Виж [1] и [9].', [1, 2]), [1]);
});

test('extractCitedOrdinals deduplicates and returns ascending order', () => {
  assert.deepEqual(
    extractCitedOrdinals('[3] после [1] после пак [3] и накрая [2].', [1, 2, 3]),
    [1, 2, 3],
  );
  assert.deepEqual(extractCitedOrdinals('[2][2][2]', [1, 2]), [2]);
});

test('extractCitedOrdinals does NOT know about code fences', () => {
  // Deliberate. Skipping code is the render-time rehype plugin's job, after
  // markdown parsing. Applying it here would make the „не е цитиран" label wrong
  // for an ordinal that is legitimately cited elsewhere in the same answer.
  assert.deepEqual(extractCitedOrdinals('const a = arr[1];', [1]), [1]);
  assert.deepEqual(extractCitedOrdinals('```js\nx[2]\n```\nВиж [2].', [1, 2]), [2]);
});

test('extractCitedOrdinals returns [] when there is nothing to cite', () => {
  assert.deepEqual(extractCitedOrdinals('Няма маркери в този текст.', [1, 2]), []);
  assert.deepEqual(extractCitedOrdinals('Срокът е 12 месеца [1].', []), []);
  assert.deepEqual(extractCitedOrdinals('', [1, 2]), []);
});

test('extractCitedOrdinals is repeatable — the shared regex carries no state', () => {
  // A module-level /g regex keeps `lastIndex` between calls. If it were not reset,
  // the second call below would silently return fewer ordinals than the first.
  const text = 'Виж [1] и [2].';
  assert.deepEqual(extractCitedOrdinals(text, [1, 2]), [1, 2]);
  assert.deepEqual(extractCitedOrdinals(text, [1, 2]), [1, 2]);
  assert.deepEqual(extractCitedOrdinals(text, [1, 2]), [1, 2]);
});

test('the ordinals extracted from an answer resolve back to citations', () => {
  // The end-to-end shape the route handler and the source panel both rely on.
  const citations = buildCitations(chunks());
  const valid = citations.map((c) => c.ordinal);
  const cited = extractCitedOrdinals('Срокът е 12 месеца [1]. Плащането е месечно [2].', valid);
  assert.deepEqual(cited, [1, 2]);
  assert.deepEqual(
    cited.map((n) => citations[n - 1].chunkId),
    ['9c81f0e2-1f4a-4d1e-9a2b-7f0c5d3e8a11', '2b7d9a44-8c1e-4b60-9f33-a0d21e6b7c02'],
  );
  // Ordinal 3 was retrieved but not cited — the „не е цитиран" case (D-17).
  assert.equal(cited.includes(3), false);
});
