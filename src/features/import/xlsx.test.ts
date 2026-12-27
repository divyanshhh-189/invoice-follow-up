import { deflateRawSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { readXlsx } from './xlsx';

/** A small zip, as a spreadsheet program writes it. */
function zip(files: Record<string, string>, stored = false): ArrayBuffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text);
    const data = stored ? raw : deflateRawSync(raw);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(name.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(stored ? 0 : 8, 10); entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(head, Buffer.from(name), data);
    directory.push(entry, Buffer.from(name));
    offset += 30 + name.length + data.length;
  }
  const table = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(table.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, table, end])).buffer;
}

const book = (sheet: string, more: Record<string, string> = {}) => ({
  'xl/workbook.xml': '<workbook><sheets><sheet name="Bills &amp; more" sheetId="1" r:id="rId7"/></sheets></workbook>',
  'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="rId7" Target="worksheets/sheet3.xml"/></Relationships>',
  'xl/sharedStrings.xml': '<sst><si><t>Customer</t></si><si><r><t>Marrow </t></r><r><t>&amp; Pine</t></r><rPh><t>no</t></rPh></si></sst>',
  'xl/styles.xml': '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd\\-mmm\\-yy"/><numFmt numFmtId="171" formatCode="[Red]0.00"/></numFmts><cellStyleXfs><xf numFmtId="14"/></cellStyleXfs><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="170"/><xf numFmtId="171"/></cellXfs></styleSheet>',
  'xl/worksheets/sheet3.xml': `<worksheet><sheetData>${sheet}</sheetData></worksheet>`,
  ...more,
});

it('reads text, numbers and dates into the rows the sheet shows', async () => {
  const sheet = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="inlineStr"><is><t>Due</t></is></c></row>'
    + '<row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="3"><v>118000.00000000001</v></c><c r="C3" s="1"><v>46188</v></c><c r="D3" s="2"><v>46188.5</v></c><c r="E3" t="str"><f>A1</f><v> INV-1 </v></c></row>';
  for (const stored of [false, true]) {
    expect(await readXlsx(zip(book(sheet), stored))).toEqual([{
      name: 'Bills & more', rows: [['Customer', '', 'Due'], [], ['Marrow & Pine', '118000', '2026-06-15', '2026-06-15', 'INV-1']],
    }]);
  }
});
it('counts days the way old Mac workbooks do', async () => {
  const files = book('<row r="1"><c r="A1" s="1"><v>44726</v></c></row>');
  files['xl/workbook.xml'] = files['xl/workbook.xml'].replace('<sheets>', '<workbookPr date1904="1"/><sheets>');
  expect((await readXlsx(zip(files)))[0]!.rows).toEqual([['2026-06-15']]);
});
it('refuses what is not a workbook', async () => {
  await expect(readXlsx(new TextEncoder().encode('Customer,Amount').buffer as ArrayBuffer)).rejects.toThrow();
  await expect(readXlsx(zip({ 'a.txt': 'x' }))).rejects.toThrow();
});
