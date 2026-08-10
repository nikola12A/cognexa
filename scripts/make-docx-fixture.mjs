/**
 * Generates tests/fixtures/headings-bg.docx deterministically.
 *
 * WHY A GENERATOR AND NOT A BINARY SOMEONE MADE IN WORD: the DOCX heading test is
 * the only proof that D-19's `heading_path` is implementable for `.docx` at all
 * (which is what D-25 required of the library choice). A fixture nobody can
 * regenerate is a fixture nobody can fix when mammoth changes its style map — and
 * "open Word and re-create it" is not a step a solo builder can rely on.
 *
 * A `.docx` is a ZIP. Every member here is written STORED (method 0, uncompressed),
 * so the whole writer is three record types — local file header, central directory
 * header, end-of-central-directory — plus a CRC32 from `node:zlib`. No dependency,
 * no compression, byte-identical output on every run (the DOS timestamp is fixed).
 *
 * Run: `npm run fixtures`
 */
import { crc32 } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FIXTURES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'tests', 'fixtures');
const TARGET = path.join(FIXTURES_DIR, 'headings-bg.docx');

// Fixed DOS timestamp (2020-01-01 00:00) so the file is byte-identical every run.
const DOS_TIME = 0;
const DOS_DATE = ((2020 - 1980) << 9) | (1 << 5) | 1;

const XML_DECL = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';

const CONTENT_TYPES = `${XML_DECL}
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

const PACKAGE_RELS = `${XML_DECL}
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

// BOTH the style ID and the style NAME are declared: mammoth's default style map
// contains `p.Heading1 => h1:fresh` AND `p[style-name='Heading 1'] => h1:fresh`,
// so declaring both makes the fixture robust to which path fires.
const STYLES = `${XML_DECL}
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
</w:styles>`;

const heading = (styleId, text) =>
  `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const paragraph = (text) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

const DOCUMENT = `${XML_DECL}
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${heading('Heading1', 'Раздел 4: Връщане на стоки')}
    ${paragraph('Стоката се връща в 14-дневен срок от получаването.')}
    ${heading('Heading2', '4.1 Условия')}
    ${paragraph('Цената е 1250.50 лв. без ДДС, съгласно чл. 5 от договора.')}
  </w:body>
</w:document>`;

const MEMBERS = [
  { name: '[Content_Types].xml', xml: CONTENT_TYPES },
  { name: '_rels/.rels', xml: PACKAGE_RELS },
  { name: 'word/styles.xml', xml: STYLES },
  { name: 'word/document.xml', xml: DOCUMENT },
];

function buildZip(members) {
  const local = [];
  const central = [];
  let offset = 0;

  for (const member of members) {
    const name = Buffer.from(member.name, 'utf8');
    const data = Buffer.from(member.xml, 'utf8');
    const sum = crc32(data) >>> 0;

    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); // local file header signature
    header.writeUInt16LE(20, 4); // version needed to extract (2.0)
    header.writeUInt16LE(0, 6); // general purpose flags
    header.writeUInt16LE(0, 8); // compression method: 0 = STORED
    header.writeUInt16LE(DOS_TIME, 10);
    header.writeUInt16LE(DOS_DATE, 12);
    header.writeUInt32LE(sum, 14);
    header.writeUInt32LE(data.length, 18); // compressed size == uncompressed
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28); // extra field length
    local.push(header, name, data);

    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); // central directory header signature
    entry.writeUInt16LE(20, 4); // version made by
    entry.writeUInt16LE(20, 6); // version needed
    entry.writeUInt16LE(0, 8);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt16LE(DOS_TIME, 12);
    entry.writeUInt16LE(DOS_DATE, 14);
    entry.writeUInt32LE(sum, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(name.length, 28);
    entry.writeUInt16LE(0, 30); // extra length
    entry.writeUInt16LE(0, 32); // comment length
    entry.writeUInt16LE(0, 34); // disk number start
    entry.writeUInt16LE(0, 36); // internal attributes
    entry.writeUInt32LE(0, 38); // external attributes
    entry.writeUInt32LE(offset, 42); // relative offset of local header
    central.push(entry, name);

    offset += header.length + name.length + data.length;
  }

  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); // end of central directory signature
  end.writeUInt16LE(0, 4); // this disk
  end.writeUInt16LE(0, 6); // disk with the central directory
  end.writeUInt16LE(members.length, 8);
  end.writeUInt16LE(members.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20); // comment length

  return Buffer.concat([...local, directory, end]);
}

await mkdir(FIXTURES_DIR, { recursive: true });
const zip = buildZip(MEMBERS);
await writeFile(TARGET, zip);
console.log(`ok    ${path.relative(process.cwd(), TARGET)}  ${zip.length} bytes  (${MEMBERS.length} zip members, STORED)`);
