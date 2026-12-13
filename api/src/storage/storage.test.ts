import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TEMPORARY_FOLDER_PREFIX } from '../template/filler.ts';
import type { Template } from '../template/setup.ts';
import { Storage } from './storage.ts';

let folder: string;
let storage: Storage;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'storage-test-'));
  vi.stubEnv('TMPDIR', folder);
  storage = new Storage(join(folder, 'data'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(folder, { recursive: true, force: true });
});

const template: Template = { name: 'Subcontract', fields: [], places: [], clauseChoices: [], fingerprint: '' };
const project = (number: string) => ({ name: number, number, address: null, owner: null, highestSubcontractNumber: null });

test('an uploaded name is never a path: files with the same or a dangerous name are read back in order', async () => {
  const files = ['../../a.docx', '../../a.docx', 'b.docx'].map((name, i) => ({ name, content: new Uint8Array([i]) }));
  const id = await storage.saveSetup(files);

  const saved = await storage.readSetup(id);
  expect(saved.map(({ name, content }) => [name, ...content])).toEqual([['../../a.docx', 0], ['../../a.docx', 1], ['b.docx', 2]]);
  expect(readdirSync(join(folder, 'data', 'setups', id)).sort()).toEqual(['0.docx', '1.docx', '2.docx', 'setup.json']);
  expect(readdirSync(folder)).toEqual(['data']);
});

test('starting the API deletes unfinished setups and contract copies, and keeps the templates', async () => {
  const setup = await storage.saveSetup([{ name: 'a.docx', content: new Uint8Array([1]) }]);
  const saved = await storage.saveTemplate(new Uint8Array([1]), template);
  const copy = `${TEMPORARY_FOLDER_PREFIX}abc`;
  mkdirSync(join(folder, copy));

  await storage.deleteAbandoned();

  await expect(storage.readSetup(setup)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  expect((await storage.listTemplates()).map(({ id }) => id)).toEqual([saved]);
  expect(readdirSync(folder)).toEqual(['data']);
});

test('updates of the company at the same time are all kept', async () => {
  const numbers = ['NB-1', 'NB-2', 'NB-3', 'NB-4'];
  await Promise.all(numbers.map((number) => storage.updateCompany({ projects: [project(number)], pastContracts: [] })));

  expect((await storage.readCompany()).projects.map(({ number }) => number)).toEqual(numbers);
});
