import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { fillContract, fillText, writeValue, type TemplatePlace } from './filler.ts';
import { findPlaces } from '../contract/finder.ts';
import { readContract } from '../contract/reader.ts';

const BODY = 'word/document.xml';
const palmetto = new Uint8Array(
  readFileSync(new URL('../../../.claude/context/challenge/docs/subcontract-palmetto-drywall.docx', import.meta.url)),
);

// The temporary folder of this file, so that other test files cannot leave anything in it.
const temporary = mkdtempSync(join(tmpdir(), 'filler-test-'));
const previousFolder = process.env.TMPDIR;
process.env.TMPDIR = temporary;
afterAll(() => {
  if (previousFolder === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = previousFolder;
  rmSync(temporary, { recursive: true, force: true });
});

describe('fillContract', () => {
  test('replaces only the given places, with special characters as they are', async () => {
    const contract = readContract(palmetto);
    const name = `O'Brien & Sons <"Best"> $& Co.`;
    const [, second] = findPlaces(contract, 'selling_company_name', 'Palmetto Drywall & Framing Co.');
    const file = await fillContract(palmetto, [{ ...second!, newText: name }], 'A & B <1>');

    expect(second).toMatchObject({ part: BODY, index: 33 });
    expect(readContract(file)).toEqual({
      title: 'A & B <1>',
      paragraphs: contract.paragraphs.map((item) =>
        (item.part === BODY && item.index === 33 ? { ...item, text: item.text.replace('Palmetto Drywall & Framing Co.', () => name) } : item)),
    });
    expect(readdirSync(temporary)).toEqual([]);
  }, 30_000);

  test('a place that does not exist gives FILL_FAILED and leaves no contract copy', async () => {
    const replacement = { part: BODY, index: 999, start: 0, end: 5, newText: 'x' };

    await expect(fillContract(palmetto, [replacement], 'x')).rejects.toMatchObject({ code: 'FILL_FAILED' });
    expect(readdirSync(temporary)).toEqual([]);
  }, 30_000);

  test('a file that SuperDoc cannot open gives FILL_FAILED and leaves no contract copy', async () => {
    await expect(fillContract(new Uint8Array([1, 2, 3]), [], 'x')).rejects.toMatchObject({ code: 'FILL_FAILED' });
    expect(readdirSync(temporary)).toEqual([]);
  }, 30_000);
});

describe('fillText', () => {
  const text = '[Name] owes [Amount] ([Amount]) on [Date].';
  const place = (code: string, start: number, label: string, form: TemplatePlace['form']): TemplatePlace =>
    ({ part: BODY, index: 0, start, end: start + label.length, text: label, code, form });
  const places = [
    place('selling_company_name', 0, '[Name]', 'uppercase'),
    place('scope_amount', 12, '[Amount]', 'words'),
    place('scope_amount', 22, '[Amount]', 'exact'),
    place('scope_effective_date', 35, '[Date]', 'shortDate'),
  ];

  test('writes each place in its own form, and keeps the label of a field without a value', () => {
    const values = new Map([['selling_company_name', 'Bayside Concrete Co.'], ['scope_amount', '$638,000.00']]);

    expect(fillText(text, places, values)).toBe(
      'BAYSIDE CONCRETE CO. owes Six Hundred Thirty-Eight Thousand and 00/100 Dollars ($638,000.00) on [Date].',
    );
  });

  test('a value that looks like a label or a replacement pattern is written as it is', () => {
    expect(fillText(text, places, new Map([['selling_company_name', '$& [Date] $1']]))).toBe('$& [DATE] $1 owes [Amount] ([Amount]) on [Date].');
  });

  test('a value that cannot be read is never written', () => {
    expect(() => writeValue('scope_effective_date', 'exact', '13/45/2026')).toThrow();
    expect(() => writeValue('scope_retainage_percentage', 'exact', 'five percent (10%)')).toThrow();
  });
});
