import { describe, expect, it } from 'vitest';
import { decodeText, parseCsv } from './csvFile';

const bytes = (...values: number[]) => new Uint8Array(values).buffer;

describe('decodeText', () => {
  it('reads UTF-8 with or without a mark', () => {
    expect(decodeText(new TextEncoder().encode('\uFEFFZoë ₹5').buffer as ArrayBuffer)).toBe('Zoë ₹5');
    expect(decodeText(new TextEncoder().encode('Zoë').buffer as ArrayBuffer)).toBe('Zoë');
  });
  it('falls back to the Windows encoding that Excel uses for plain CSV', () => {
    expect(decodeText(bytes(0x5a, 0x6f, 0xeb))).toBe('Zoë');
  });
  it('reads UTF-16, which Excel uses for Unicode text', () => {
    expect(decodeText(bytes(0xff, 0xfe, 0x41, 0, 0x42, 0))).toBe('AB');
  });
});

describe('parseCsv', () => {
  it('handles quotes, commas and line breaks inside a cell', () => {
    expect(parseCsv('a,b\r\n"x, ""y""","1\n2"\r\n')).toEqual([['a', 'b'], ['x, "y"', '1\n2']]);
  });
  it.each([';', '\t'])('finds the separator "%s"', (mark) => {
    expect(parseCsv(`a${mark}b\n"1,5"${mark}2`)).toEqual([['a', 'b'], ['1,5', '2']]);
  });
  it('keeps blank lines, so row numbers match the spreadsheet', () => {
    expect(parseCsv('a,b\n\n1,2')).toEqual([['a', 'b'], [''], ['1', '2']]);
  });
  it('removes the apostrophe this app adds against formulas, and no other', () => {
    expect(parseCsv("'+91 1,'=x,'tis")).toEqual([['+91 1', '=x', "'tis"]]);
  });
});
