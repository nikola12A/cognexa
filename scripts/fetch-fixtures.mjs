/**
 * Downloads the three public Bulgarian PDFs that 02-RESEARCH.md measured into
 * tests/fixtures/ (gitignored — the bytes are not ours to commit).
 *
 * These are the documents every number in the research came from: three producers,
 * three PDF generators, 3 + 3 + 15 pages, zero U+FFFD. Synthetic PDFs cannot
 * replace them — a hand-built PDF has no font-size variation, so the D-19 heading
 * heuristic would be untested, and no embedded ToUnicode map, so EXT-06 would be
 * untested too.
 *
 * Run: `npm run fixtures`
 */
import { mkdir, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');

const FIXTURES = [
  { url: 'https://www.tera-bg.com/files/Exported2.pdf', file: 'exported2.pdf', pages: 3 },
  { url: 'https://www.viemaconsult.com/GD_Izvurshena_rabota.pdf', file: 'gd-izvurshena.pdf', pages: 3 },
  {
    url: 'https://www.parliament.bg/pub/publicprocurement/20171005031503Prilojeneie_6_Prevodi.pdf',
    file: 'prilojenie-6.pdf',
    pages: 15,
  },
];

async function exists(file) {
  try {
    await stat(file);
    return true;
  } catch {
    return false;
  }
}

async function main() {
  await mkdir(FIXTURES_DIR, { recursive: true });

  const failures = [];

  for (const fixture of FIXTURES) {
    const target = path.join(FIXTURES_DIR, fixture.file);

    if (await exists(target)) {
      const { size } = await stat(target);
      console.log(`skip  ${fixture.file}  (already present, ${size} bytes)`);
      continue;
    }

    try {
      const response = await fetch(fixture.url);
      if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText}`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length === 0) throw new Error('empty response body');
      await writeFile(target, bytes);
      console.log(`ok    ${fixture.file}  ${bytes.length} bytes  (${fixture.pages} pp.)  <- ${fixture.url}`);
    } catch (err) {
      failures.push({ ...fixture, reason: err instanceof Error ? err.message : String(err) });
      console.error(`FAIL  ${fixture.file}  ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  if (failures.length > 0) {
    // Loud on purpose. A silently skipped download turns every PDF assertion into
    // a skipped test, and a green run with zero PDF coverage is worse than a red one.
    console.error(`\n${failures.length} fixture(s) could not be downloaded:`);
    for (const failure of failures) console.error(`  - ${failure.url} (${failure.reason})`);
    process.exit(1);
  }

  console.log(`\nFixtures in ${FIXTURES_DIR}`);
}

await main();
