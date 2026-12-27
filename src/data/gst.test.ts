import { describe, expect, it } from 'vitest';
import { isGstin, stateOfGstin, taxSummary, validateInvoice, type InvoiceLine, type TaxDetails } from './index';
import { makeInput } from './test-utils';

/** A made-up body with a check digit worked out by hand below. */
const GSTIN = '27AAPFU0939F1ZV';
const line = (patch: Partial<InvoiceLine> = {}): InvoiceLine => ({ description: 'Design', hsn: '9983', quantity: 1, unit: '', rateMinor: 100000, gstPercent: 18, ...patch });
const party = (stateCode: string, gstin = '') => ({ name: 'X', address: 'Y', gstin, stateCode });
const tax = (patch: Partial<TaxDetails> = {}): TaxDetails => ({
  seller: party('27', GSTIN), buyer: party('27'), placeOfSupply: '27', reverseCharge: false, roundOff: false, ...patch,
});

describe('GSTIN', () => {
  it('checks the shape, the state and the check digit', () => {
    expect(isGstin(GSTIN)).toBe(true);
    expect(isGstin('27AAPFU0939F1ZW')).toBe(false);
    expect(isGstin('00AAPFU0939F1ZV')).toBe(false);
    expect(isGstin('27aapfu0939f1zv')).toBe(false);
    expect(stateOfGstin(GSTIN)).toBe('27');
  });
});

describe('taxSummary', () => {
  it('splits tax in two within a state and charges IGST across states', () => {
    expect(taxSummary([line()], tax())).toMatchObject({ taxableMinor: 100000, cgstMinor: 9000, sgstMinor: 9000, igstMinor: 0, totalMinor: 118000, stateTaxName: 'SGST' });
    expect(taxSummary([line()], tax({ placeOfSupply: '29' }))).toMatchObject({ cgstMinor: 0, sgstMinor: 0, igstMinor: 18000, totalMinor: 118000 });
  });
  it('names UTGST in union territories without a legislature', () => {
    expect(taxSummary([line()], tax({ seller: party('04', GSTIN), placeOfSupply: '04' })).stateTaxName).toBe('UTGST');
  });
  it('keeps odd paise equal between the halves, and handles part quantities', () => {
    const { cgstMinor, sgstMinor, taxableMinor } = taxSummary([line({ quantity: 1.5, rateMinor: 333, gstPercent: 5 })], tax());
    expect(taxableMinor).toBe(500);
    expect(cgstMinor).toBe(sgstMinor);
  });
  it('rounds the total to a whole rupee when asked, and shows by how much', () => {
    expect(taxSummary([line({ rateMinor: 10033 })], tax({ roundOff: true }))).toMatchObject({ roundOffMinor: -39, totalMinor: 11800 });
  });
  it('leaves tax out of the total under reverse charge', () => {
    expect(taxSummary([line()], tax({ reverseCharge: true }))).toMatchObject({ totalMinor: 100000, cgstMinor: 9000 });
  });
  it('titles the document by what it is', () => {
    expect(taxSummary([line()], tax()).title).toBe('Tax invoice');
    expect(taxSummary([line({ gstPercent: 0 })], tax()).title).toBe('Bill of supply');
    expect(taxSummary([line({ gstPercent: 0 })], tax({ seller: party('27') })).title).toBe('Invoice');
  });
});

describe('an invoice with items', () => {
  const good = makeInput({ currency: 'INR', amountMinor: 118000, lines: [line()], tax: tax() });
  it('must add up to its amount', () => {
    expect(validateInvoice(good)).toEqual({});
    expect(validateInvoice({ ...good, amountMinor: 1 })).toHaveProperty('amountMinor');
  });
  it('needs a number GST allows', () => {
    expect(validateInvoice({ ...good, number: 'INV 1' })).toHaveProperty('number');
    expect(validateInvoice({ ...good, number: 'A'.repeat(17) })).toHaveProperty('number');
  });
  it('needs a description, a sound quantity, and no tax from an unregistered seller', () => {
    for (const bad of [line({ description: ' ' }), line({ quantity: 0 }), line({ quantity: NaN }), line({ gstPercent: 101 }), line({ hsn: 'abc' })]) {
      expect(validateInvoice({ ...good, lines: [bad] })).toHaveProperty('lines');
    }
    expect(validateInvoice({ ...good, tax: tax({ seller: party('27') }) })).toHaveProperty('lines');
  });
});
