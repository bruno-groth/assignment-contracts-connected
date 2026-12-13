import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { readContract, type Contract } from './reader.ts';

const BODY = 'word/document.xml';
const HEADER = 'word/header1.xml';
const FOOTER = 'word/footer1.xml';

const readSample = (name: string) =>
  new Uint8Array(
    readFileSync(new URL(`../../../.claude/context/challenge/docs/subcontract-${name}.docx`, import.meta.url)),
  );

/** Replaces raw XML in one part of a sample. Fails if the text to replace is not there. */
function editPart(file: Uint8Array, part: string, from: string, to: string): Uint8Array {
  const files = unzipSync(file);
  const xml = strFromU8(files[part]!);
  expect(xml, `fixture: ${part} has no ${from}`).toContain(from);
  files[part] = strToU8(xml.replaceAll(from, () => to));
  return zipSync(files);
}

const indexesOf = (contract: Contract, part: string) =>
  contract.paragraphs.filter((p) => p.part === part).map((p) => p.index);

const textAt = (contract: Contract, part: string, index: number) =>
  contract.paragraphs.find((p) => p.part === part && p.index === index)?.text;

describe.each([
  {
    sample: 'palmetto-drywall',
    number: 'NB-2026-047-SC-005',
    project: 'Lakewood Elementary School Addition',
    company: 'Palmetto Drywall & Framing Co.',
    uppercase: 'PALMETTO DRYWALL & FRAMING CO.',
    address: '1925 Old Tampa Highway, Lakeland, FL 33815',
    effective: 'May 11, 2026',
  },
  {
    sample: 'summit-ridge-electric',
    number: 'NB-2026-031-SC-014',
    project: 'Riverside Medical Office Building',
    company: 'Summit Ridge Electric, LLC',
    uppercase: 'SUMMIT RIDGE ELECTRIC, LLC',
    address: '410 Industrial Parkway, Unit B, Brandon, FL 33511',
    effective: 'March 2, 2026',
  },
  {
    sample: 'gulfstream-mechanical',
    number: 'NB-2026-031-SC-022',
    project: 'Riverside Medical Office Building',
    company: 'Gulfstream Mechanical Services, Inc.',
    uppercase: 'GULFSTREAM MECHANICAL SERVICES, INC.',
    address: '77 Commerce Way, Clearwater, FL 33760',
    effective: 'March 9, 2026',
  },
])('readContract: $sample', ({ sample, number, project, company, uppercase, address, effective }) => {
  const contract = readContract(readSample(sample));

  test('returns the 51 paragraphs with text and keeps their position in the file', () => {
    // Body paragraph 15 is the empty line after the project table.
    expect(indexesOf(contract, BODY)).toEqual([...Array(49).keys()].filter((i) => i !== 15));
    expect(indexesOf(contract, HEADER)).toEqual([0, 1]);
    expect(indexesOf(contract, FOOTER)).toEqual([0]);
    expect(contract.paragraphs).toHaveLength(51);
  });

  test('reads the title property', () => {
    expect(contract.title).toBe(`Subcontract ${number}`);
  });

  test('reads header and footer with tabs, and page numbers as #', () => {
    expect(textAt(contract, HEADER, 0)).toBe(`NORTHGATE BUILDERS, INC.\t\tSubcontract No. ${number}`);
    expect(textAt(contract, HEADER, 1)).toBe(`\tProject: ${project}`);
    expect(textAt(contract, FOOTER, 0)).toBe(`${company}\tSubcontractor Initials: ________\tPage # of #`);
  });

  test('reads body and table text exactly, including & and curly quotes', () => {
    expect(textAt(contract, BODY, 2)).toBe(
      `This Subcontract Agreement (the “Subcontract”) is entered into as of ${effective} (the “Effective Date”) ` +
        'by and between Northgate Builders, Inc., a Florida corporation with offices at 1450 Harbor Point Drive, ' +
        `Suite 300, Tampa, FL 33602 (“Contractor”), and ${company}, with offices at ${address} (“Subcontractor”).`,
    );
    expect(textAt(contract, BODY, 12)).toBe(number);
    expect(textAt(contract, BODY, 29)).toContain('and workers’ compensation as required by Florida law.');
    expect(textAt(contract, BODY, 40)).toBe(uppercase);
    expect(textAt(contract, BODY, 45)).toBe('Title: Vice President of Operations');
  });
});

describe('readContract: files edited in Word', () => {
  const palmetto = readSample('palmetto-drywall');

  test('joins a value that Word split into several runs', () => {
    const splitAt = '</w:t></w:r><w:proofErr w:type="spellStart"/><w:r><w:rPr><w:b/></w:rPr><w:t>';
    const splitName = editPart(palmetto, BODY, 'Angela Brooks-Whitfield', `Angela Brooks-${splitAt}Whitfield`);
    const splitBoth = editPart(splitName, BODY, 'five percent (5%)', `five percent (${splitAt}5%)`);

    expect(readContract(splitBoth)).toEqual(readContract(palmetto));
  });

  test('writes page numbers as # when the field is split into runs and shows other pages', () => {
    const field = (name: string, cached: string) =>
      `<w:fldChar w:fldCharType="begin"/><w:instrText xml:space="preserve"> ${name} </w:instrText>` +
      `<w:fldChar w:fldCharType="separate"/><w:t>${cached}</w:t><w:fldChar w:fldCharType="end"/>`;
    const splitField = (name: string, cached: string) =>
      field(name, cached).replaceAll('/><w:', '/></w:r><w:r><w:').replaceAll('</w:t><', '</w:t></w:r><w:r><');
    const page = editPart(palmetto, FOOTER, field('PAGE', '1'), splitField('PAGE', '2'));
    const pages = editPart(page, FOOTER, field('NUMPAGES', '1'), splitField('NUMPAGES', '12'));

    expect(readContract(pages)).toEqual(readContract(palmetto));
  });
});

describe('readContract: damaged files', () => {
  const palmetto = readSample('palmetto-drywall');
  const withPart = (part: string, change: (xml: string) => string) => {
    const files = unzipSync(palmetto);
    files[part] = strToU8(change(strFromU8(files[part]!)));
    return zipSync(files);
  };
  /** Keeps whole tags only, so the XML is readable but unfinished. */
  const cutInsideParagraph = (xml: string) => xml.slice(0, xml.lastIndexOf('</w:r>') + '</w:r>'.length);
  const cutAfterParagraph = (xml: string) => xml.slice(0, xml.lastIndexOf('</w:p>') + '</w:p>'.length);

  test.each([
    ['the body stops inside a paragraph', BODY, cutInsideParagraph],
    ['the body stops after a paragraph', BODY, cutAfterParagraph],
    ['the header stops inside a paragraph', HEADER, cutInsideParagraph],
    ['the header stops after a paragraph', HEADER, cutAfterParagraph],
    ['the body has an unreadable tag', BODY, (xml: string) => xml.replace('</w:p>', '<w:p <</w:p>')],
    ['the body has another root element', BODY, () => '<?xml version="1.0"?><html><body><p>Hello</p></body></html>'],
  ])('throws when %s', (_case, part, change) => {
    expect(() => readContract(withPart(part, change))).toThrow();
  });
});
