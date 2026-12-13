// Shared by the route tests: an app with its own empty folder, and the three sample contracts.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterAll, expect, vi } from 'vitest';
import { buildApp } from '../app.ts';
import { readContract } from '../contract/reader.ts';
import { Storage } from '../storage/storage.ts';
import type { FieldAnswer } from '../template/setup.ts';

export const BODY = 'word/document.xml';
export const HEADER = 'word/header1.xml';
export const FOOTER = 'word/footer1.xml';

const RIVERSIDE = {
  project_name: 'Riverside Medical Office Building',
  project_number: 'NB-2026-031',
  project_location_address: '2200 W. Kennedy Blvd, Tampa, FL 33609',
  project_owner_name: 'Riverside Health Partners, LLC',
  scope_retainage_percentage: 'ten percent (10%)',
};
export const VALUES = {
  palmetto: {
    selling_company_name: 'Palmetto Drywall & Framing Co.',
    selling_company_issuing_office_address: '1925 Old Tampa Highway, Lakeland, FL 33815',
    selling_company_license_number: 'CBC1261544',
    selling_company_default_signer_name: 'Angela Brooks-Whitfield',
    selling_company_default_signer_title: 'Managing Member',
    project_name: 'Lakewood Elementary School Addition',
    project_number: 'NB-2026-047',
    project_location_address: '8800 Lakewood Ranch Road, Sarasota, FL 34240',
    project_owner_name: 'Coastal County School Board',
    project_estimated_start_date: 'June 1, 2026',
    project_estimated_end_date: 'October 30, 2026',
    scope_name: 'Metal Framing and Drywall Work',
    scope_description:
      'Cold-formed metal stud framing, gypsum board partitions and ceilings, acoustical insulation, taping and ' +
      'finishing to Level 4, and fire-rated assemblies for the new two-story classroom wing, as shown on drawings ' +
      'A-201 through A-240.',
    scope_contract_number: 'NB-2026-047-SC-005',
    scope_amount: '$412,750.00',
    scope_retainage_percentage: 'five percent (5%)',
    scope_effective_date: 'May 11, 2026',
  },
  summit: {
    ...RIVERSIDE,
    selling_company_name: 'Summit Ridge Electric, LLC',
    selling_company_issuing_office_address: '410 Industrial Parkway, Unit B, Brandon, FL 33511',
    selling_company_license_number: 'EC13008421',
    selling_company_default_signer_name: 'Maria L. Santos',
    selling_company_default_signer_title: 'President',
    project_estimated_start_date: 'April 6, 2026',
    project_estimated_end_date: 'December 18, 2026',
    scope_name: 'Electrical Work',
    scope_description:
      'Complete electrical systems for the four-story medical office building, including the main switchgear, power ' +
      'distribution, branch circuits, lighting and lighting controls, emergency generator connection, fire alarm ' +
      'rough-in and all associated testing, as shown on drawings E-001 through E-412.',
    scope_contract_number: 'NB-2026-031-SC-014',
    scope_amount: '$1,284,500.00',
    scope_effective_date: 'March 2, 2026',
  },
};
export type Answered = keyof typeof VALUES;
/** The answer "Not in my contracts" for the fields that no sample has. */
export const NOT_IN_SAMPLES = { selling_company_dba: null, selling_company_tin: null, scope_due_date: null };

const readSample = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../.claude/context/challenge/docs/subcontract-${name}.docx`, import.meta.url)));
export const FILES = {
  palmetto: readSample('palmetto-drywall'),
  summit: readSample('summit-ridge-electric'),
  gulfstream: readSample('gulfstream-mechanical'),
};
export type Sample = keyof typeof FILES;

/** Replaces raw XML in one part. Fails if the text to replace is not there. */
export function editPart(file: Uint8Array, part: string, from: string, to: string): Uint8Array {
  const files = unzipSync(file);
  const xml = strFromU8(files[part]!);
  expect(xml, `fixture: ${part} has no ${from}`).toContain(from);
  files[part] = strToU8(xml.replaceAll(from, () => to));
  return zipSync(files, { level: 0 });
}

export const textAt = (file: Uint8Array, part: string, index: number) =>
  readContract(file).paragraphs.find((item) => item.part === part && item.index === index)?.text;

/** One file of a request. */
export const upload = (sample: Sample, content: Uint8Array = FILES[sample]) =>
  ({ name: `${sample}.docx`, content: Buffer.from(content).toString('base64') });

/** A changed value of undefined leaves the field without an answer. */
export const answersFor = (sample: Answered, changes: Record<string, string | null | undefined> = {}): FieldAnswer[] =>
  Object.entries({ ...VALUES[sample], ...changes })
    .flatMap(([code, sourceText]) => (sourceText === undefined ? [] : [{ code, sourceText }]));

/** No AI key, no network and nothing outside a temporary folder. */
export function startTestApi() {
  const folder = mkdtempSync(join(tmpdir(), 'routes-test-'));
  // Contract copies made while filling also go here, so that other test files cannot touch them.
  vi.stubEnv('TMPDIR', folder);
  vi.stubEnv('GEMINI_API_KEY', '');
  vi.stubEnv('OPENROUTER_API_KEY', '');
  vi.spyOn(console, 'info').mockImplementation(() => {});
  const network = vi.fn<typeof fetch>(async () => { throw new Error('No network in tests.'); });
  vi.stubGlobal('fetch', network);

  const data = join(folder, 'data');
  const app = buildApp(new Storage(data));
  app.log.level = 'silent';
  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    app, data, network,
    post: (url: string, payload: object) => app.inject({ method: 'POST', url, payload }),
    get: (url: string) => app.inject({ method: 'GET', url }),
  };
}
