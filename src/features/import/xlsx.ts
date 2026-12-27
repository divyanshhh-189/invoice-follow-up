/** Reads the cells of an Excel workbook on this device: values only, no formulas, macros or links. */

export interface Sheet { name: string; rows: string[][]; }

const MAX_UNPACKED = 80 * 1024 * 1024;
const MAX_ROW = 100_000;
const MAX_COLUMN = 500;

async function inflate(data: Uint8Array<ArrayBuffer>, limit: number): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    // A tiny file can unpack into gigabytes.
    if (length > limit) { void reader.cancel(); throw new Error('Too large'); }
    chunks.push(value);
  }
  const whole = new Uint8Array(length);
  let at = 0;
  for (const chunk of chunks) { whole.set(chunk, at); at += chunk.length; }
  return whole;
}

/** The files inside a zip, unpacked when asked for. */
function openZip(buffer: ArrayBuffer): (name: string) => Promise<string | undefined> {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error('Not a zip');
  const entries = new Map<string, { method: number; size: number; at: number }>();
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Damaged zip');
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameLength));
    entries.set(name, { method: view.getUint16(at + 10, true), size: view.getUint32(at + 20, true), at: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  let budget = MAX_UNPACKED;
  return async (name) => {
    const entry = entries.get(name);
    if (!entry) return undefined;
    const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);
    const packed = new Uint8Array(buffer, start, entry.size);
    if (entry.method !== 0 && entry.method !== 8) throw new Error('Unknown packing');
    const bytes = entry.method === 0 ? packed : await inflate(packed, budget);
    budget -= bytes.length;
    return new TextDecoder().decode(bytes);
  };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text: string): string => text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, name: string) => {
  if (name[0] !== '#') return ENTITIES[name] ?? whole;
  const code = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
});

interface Token { kind: 'open' | 'close' | 'text'; name: string; text: string; attribute: (name: string) => string | undefined; }

/** Enough XML for the plain, machine-written files in a workbook. */
function* tokens(xml: string): Generator<Token> {
  for (const [, close, name = '', attributes = '', empty, text = ''] of xml.matchAll(/<(\/?)(?:[\w-]+:)?([\w-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g)) {
    const attribute = (wanted: string) => {
      const found = attributes.match(new RegExp(`(?:^|[\\s])${wanted}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`));
      return found ? decode(found[1] ?? found[2] ?? '') : undefined;
    };
    if (!name) yield { kind: 'text', name: '', text: decode(text), attribute };
    else {
      yield { kind: close ? 'close' : 'open', name, text: '', attribute };
      if (empty) yield { kind: 'close', name, text: '', attribute };
    }
  }
}

function sharedStrings(xml: string): string[] {
  const all: string[] = [];
  let inText = false;
  let phonetic = false;
  for (const { kind, name, text } of tokens(xml)) {
    if (kind === 'text') { if (inText && !phonetic) all[all.length - 1] += text; }
    else if (name === 'si' && kind === 'open') all.push('');
    else if (name === 't') inText = kind === 'open';
    else if (name === 'rPh') phonetic = kind === 'open';
  }
  return all;
}

/** For each cell style, whether it shows a date. */
function dateStyles(xml: string): boolean[] {
  const custom = new Map<string, boolean>();
  const styles: boolean[] = [];
  let inCells = false;
  for (const { kind, name, attribute } of tokens(xml)) {
    if (name === 'cellXfs') inCells = kind === 'open';
    if (kind !== 'open') continue;
    if (name === 'numFmt') {
      const code = (attribute('formatCode') ?? '').replace(/"[^"]*"|\\.|\[(?!h|m|s)[^\]]*\]/gi, '');
      custom.set(attribute('numFmtId') ?? '', /[dy]/i.test(code));
    } else if (name === 'xf' && inCells) {
      const id = attribute('numFmtId') ?? '0';
      const built = Number(id);
      styles.push(custom.get(id) ?? ((built >= 14 && built <= 17) || built === 22 || (built >= 27 && built <= 36) || (built >= 50 && built <= 58)));
    }
  }
  return styles;
}

function columnOf(reference: string): number {
  let column = 0;
  for (const letter of reference.match(/^[A-Z]+/)?.[0] ?? '') column = column * 26 + letter.charCodeAt(0) - 64;
  return column - 1;
}

const DAY_MS = 86_400_000;

function numberText(value: string, isDate: boolean, epoch: number): string {
  const number = Number(value);
  if (!Number.isFinite(number)) return value;
  if (isDate && number >= 1) return new Date(epoch + Math.floor(number) * DAY_MS).toISOString().slice(0, 10);
  // Spreadsheets store 118000 as 118000.00000000001 now and then.
  return String(Math.round(number * 1e6) / 1e6);
}

function readSheet(xml: string, strings: string[], dates: boolean[], epoch: number): string[][] {
  const rows: string[][] = [];
  let row = -1;
  let column = -1;
  let type = '';
  let style = 0;
  let value = '';
  let reading = false;
  for (const { kind, name, text, attribute } of tokens(xml)) {
    if (kind === 'text') { if (reading) value += text; continue; }
    if (name === 'row' && kind === 'open') {
      row = attribute('r') ? Number(attribute('r')) - 1 : row + 1;
      if (!(row < MAX_ROW)) throw new Error('Too large');
      while (rows.length <= row) rows.push([]);
      column = -1;
    } else if (name === 'c' && kind === 'open') {
      const reference = attribute('r');
      column = reference ? columnOf(reference) : column + 1;
      type = attribute('t') ?? 'n';
      style = Number(attribute('s') ?? 0);
      value = '';
    } else if (name === 'v' || name === 't') reading = kind === 'open';
    else if (name === 'c' && value !== '' && row >= 0 && column >= 0 && column < MAX_COLUMN) {
      const cells = rows[row]!;
      while (cells.length < column) cells.push('');
      cells[column] = (type === 's' ? strings[Number(value)] ?? '' : type === 'n' ? numberText(value, dates[style] ?? false, epoch)
        : type === 'e' ? '' : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : value).trim();
    }
  }
  return rows;
}

/** Every sheet that holds something, in the workbook's order. Rows keep their numbers, blank ones included. */
export async function readXlsx(buffer: ArrayBuffer): Promise<Sheet[]> {
  const read = openZip(buffer);
  const workbook = await read('xl/workbook.xml');
  if (!workbook) throw new Error('Not a workbook');
  const targets = new Map<string, string>();
  for (const { kind, name, attribute } of tokens(await read('xl/_rels/workbook.xml.rels') ?? '')) {
    if (kind === 'open' && name === 'Relationship') targets.set(attribute('Id') ?? '', attribute('Target') ?? '');
  }
  const strings = sharedStrings(await read('xl/sharedStrings.xml') ?? '');
  const dates = dateStyles(await read('xl/styles.xml') ?? '');
  const listed: { name: string; path: string }[] = [];
  let epoch = Date.UTC(1899, 11, 30);
  for (const { kind, name, attribute } of tokens(workbook)) {
    if (kind !== 'open') continue;
    if (name === 'workbookPr' && /^(1|true)$/.test(attribute('date1904') ?? '')) epoch = Date.UTC(1904, 0, 1);
    if (name === 'sheet') {
      const target = targets.get(attribute('(?:\\w+:)?id') ?? '') ?? '';
      listed.push({ name: attribute('name') ?? '', path: target.startsWith('/') ? target.slice(1) : `xl/${target}` });
    }
  }
  const sheets: Sheet[] = [];
  for (const { name, path } of listed) {
    const xml = await read(path);
    const rows = xml ? readSheet(xml, strings, dates, epoch) : [];
    if (rows.some((row) => row.some(Boolean))) sheets.push({ name, rows });
  }
  return sheets;
}
