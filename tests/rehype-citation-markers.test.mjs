/**
 * Executed proof for lib/ui/rehype-citation-markers.ts — the `[n]` transform that
 * turns the model's prose markers into interactive controls.
 *
 * Three of the assertions below are security assertions, not styling checks:
 *
 *  - The UNMATCHED-ORDINAL case is the hallucination guard (D-14). A marker whose
 *    ordinal has no matching citation must survive as literal text, because a
 *    citation is a link only when a matching source part exists and a fabricated
 *    target is worse than no target at all.
 *  - The FENCED-CODE and INLINE-CODE cases prove the transform cannot corrupt code
 *    the model emits. That is the whole reason the split runs on text nodes after
 *    markdown parsing rather than as a regex over the raw markdown string.
 *
 * Route taken: the REAL unified pipeline (`unified` + `remark-parse` + `remark-gfm`
 * + `remark-rehype`), which resolves from node_modules as a transitive dependency of
 * react-markdown@10. `rehype-stringify` is NOT resolvable, so instead of asserting on
 * a serialised HTML string these tests assert on the produced hast node structure —
 * the same evidence, one dependency lighter. The markdown is genuinely parsed, so the
 * `pre > code` and inline-`code` nestings under test are the ones react-markdown will
 * actually hand the plugin at runtime, not a hand-built approximation of them.
 *
 * Run via `npm test`.
 */
import test from 'node:test';
import assert from 'node:assert/strict';

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import { visit } from 'unist-util-visit';

import { rehypeCitationMarkers } from '../lib/ui/rehype-citation-markers.ts';

/** Parse markdown to hast exactly as react-markdown does, then run the plugin. */
function transform(markdown, validOrdinals) {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype);
  const tree = processor.runSync(processor.parse(markdown));
  rehypeCitationMarkers({ validOrdinals })(tree);
  return tree;
}

/** Every marker element the plugin produced, in document order. */
function markers(tree) {
  const found = [];
  visit(tree, 'element', (node) => {
    const ordinal = node.properties?.dataCitation;
    if (node.tagName === 'span' && ordinal !== undefined) {
      found.push({ ordinal, text: textOf(node) });
    }
  });
  return found;
}

/** Concatenated text of a subtree — used to prove nothing was lost or reordered. */
function textOf(node) {
  if (node.type === 'text') return node.value;
  if (Array.isArray(node.children)) return node.children.map(textOf).join('');
  return '';
}

/** The first element with this tag name. */
function firstElement(tree, tagName) {
  let hit = null;
  visit(tree, 'element', (node) => {
    if (hit === null && node.tagName === tagName) hit = node;
  });
  return hit;
}

// --- matched ordinals become marker elements --------------------------------

test('two matched ordinals produce two data-citation spans', () => {
  const tree = transform('Срокът е 12 месеца [1], а плащането е месечно [2].', [1, 2]);
  const found = markers(tree);

  assert.equal(found.length, 2, `expected 2 markers, got ${JSON.stringify(found)}`);
  assert.equal(found[0].ordinal, '1');
  assert.equal(found[1].ordinal, '2');
  assert.equal(found[0].text, '[1]');
  assert.equal(found[1].text, '[2]');
});

test('text before, between and after markers is preserved exactly and in order', () => {
  const source = 'Срокът е 12 месеца [1], а плащането е месечно [2].';
  const tree = transform(source, [1, 2]);
  const paragraph = firstElement(tree, 'p');

  assert.equal(textOf(paragraph), source);
  assert.deepEqual(
    paragraph.children.map((child) => (child.type === 'text' ? child.value : `<${child.properties.dataCitation}>`)),
    ['Срокът е 12 месеца ', '<1>', ', а плащането е месечно ', '<2>', '.'],
  );
});

// --- the hallucination guard ------------------------------------------------

test('an unmatched ordinal is left as literal text — no marker element is produced', () => {
  const source = 'Няма клауза за [9] предсрочно прекратяване [17].';
  const tree = transform(source, [1, 2]);

  assert.deepEqual(markers(tree), [], 'an ordinal with no matching citation must never become a control');
  assert.equal(textOf(tree), source, 'the prose must survive byte-identical');

  const paragraph = firstElement(tree, 'p');
  assert.equal(paragraph.children.length, 1);
  assert.equal(paragraph.children[0].type, 'text');
});

test('a matched ordinal beside an unmatched one splits only the matched one', () => {
  const source = 'Срокът е 12 месеца [1], но [9] не съществува.';
  const tree = transform(source, [1, 2]);
  const found = markers(tree);

  assert.equal(found.length, 1);
  assert.equal(found[0].ordinal, '1');
  assert.equal(textOf(tree), source);
});

// --- code is immune ---------------------------------------------------------

test('a fenced code block containing arr[1] is untouched', () => {
  const tree = transform('```js\nconst a = arr[1];\n```\n', [1, 2]);

  assert.deepEqual(markers(tree), []);

  const code = firstElement(tree, 'code');
  assert.notEqual(code, null, 'expected a <code> element inside <pre>');
  assert.equal(code.children.length, 1);
  assert.equal(code.children[0].type, 'text');
  assert.equal(code.children[0].value, 'const a = arr[1];\n');
});

test('inline code x[2] is untouched while a marker in the same paragraph still splits', () => {
  const tree = transform('Виж `x[2]` инлайн код [2].', [1, 2]);
  const found = markers(tree);

  assert.equal(found.length, 1, 'only the prose marker may split');
  assert.equal(found[0].ordinal, '2');

  const code = firstElement(tree, 'code');
  assert.equal(code.children.length, 1);
  assert.equal(code.children[0].value, 'x[2]');
});

// --- the digit window -------------------------------------------------------

test('two-digit ordinals match and three-digit ones do not', () => {
  const twoDigit = transform('Виж [10] и [99].', [10, 99]);
  assert.deepEqual(
    markers(twoDigit).map((m) => m.ordinal),
    ['10', '99'],
  );

  const threeDigit = transform('Виж [100].', [100]);
  assert.deepEqual(markers(threeDigit), [], '[100] is outside the 1-2 digit pattern');
  assert.equal(textOf(threeDigit), 'Виж [100].');
});

// --- Cyrillic adjacency -----------------------------------------------------

test('a marker adjacent to Cyrillic with no surrounding space still splits correctly', () => {
  const source = 'договорът[1]изтича';
  const tree = transform(source, [1]);
  const paragraph = firstElement(tree, 'p');

  assert.deepEqual(
    paragraph.children.map((child) => (child.type === 'text' ? child.value : `<${child.properties.dataCitation}>`)),
    ['договорът', '<1>', 'изтича'],
  );
  assert.equal(textOf(tree), source);
});

// --- markers survive inline formatting --------------------------------------

test('a marker inside bold prose is split without disturbing the emphasis element', () => {
  const tree = transform('Срокът е **12 месеца [1]** според договора.', [1]);
  const found = markers(tree);

  assert.equal(found.length, 1);
  assert.equal(found[0].ordinal, '1');
  assert.notEqual(firstElement(tree, 'strong'), null);
  assert.equal(textOf(tree), 'Срокът е 12 месеца [1] според договора.');
});
