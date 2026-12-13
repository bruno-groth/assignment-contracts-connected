import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ContractError } from '../contract/errors.ts';
import { TEMPORARY_FOLDER_PREFIX } from '../template/filler.ts';
import type { CreatedContract } from '../template/newContract.ts';
import type { CompanyData, Template, UploadedFile } from '../template/setup.ts';
import { addToCompany, type NewCompanyData } from './company.ts';

const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

const NOT_FOUND = {
  setups: 'This setup is no longer here. Please add your contracts again.',
  templates: 'This template could not be found.',
  contracts: 'This contract could not be found. Please create it again.',
};
type Kind = keyof typeof NOT_FOUND;

type SavedTemplate = Template & { createdAt: string };
export type ContractDetails = Omit<CreatedContract, 'file'>;

/** Keeps everything as files. Each one is written in a folder for unfinished work and then moved, so it is never half written. */
export class Storage {
  readonly #folder: string;
  #lastUpdate: Promise<void> = Promise.resolve();

  constructor(folder: string) {
    this.#folder = folder;
  }

  /** Only for the start of the API, when nothing can be in use. */
  async deleteAbandoned(): Promise<void> {
    const leftBehind = (await readdir(tmpdir())).filter((name) => name.startsWith(TEMPORARY_FOLDER_PREFIX));
    const folders = [...leftBehind.map((name) => join(tmpdir(), name)), join(this.#folder, 'setups'), join(this.#folder, 'unfinished')];
    await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })));
  }

  // The uploaded names are only data. They are never part of a path.
  saveSetup(files: UploadedFile[]): Promise<string> {
    const contents = files.map(({ content }, position) => [`${position}.docx`, content] as const);
    return this.#save('setups', { ...Object.fromEntries(contents), 'setup.json': toJson(files.map(({ name }) => name)) });
  }

  async readSetup(id: string): Promise<UploadedFile[]> {
    const names = await this.#readJson<string[]>('setups', id, 'setup.json');
    return Promise.all(names.map(async (name, position) => ({ name, content: await this.#read('setups', id, `${position}.docx`) })));
  }

  async deleteSetup(id: string): Promise<void> {
    await rm(this.#pathOf('setups', id), { recursive: true, force: true });
  }

  saveTemplate(file: Uint8Array, template: Template): Promise<string> {
    const saved: SavedTemplate = { ...template, createdAt: new Date().toISOString() };
    return this.#save('templates', { 'template.docx': file, 'template.json': toJson(saved) });
  }

  readTemplate(id: string): Promise<Template> {
    return this.#readJson<SavedTemplate>('templates', id, 'template.json');
  }

  readTemplateFile(id: string): Promise<Uint8Array> {
    return this.#read('templates', id, 'template.docx');
  }

  /** Newest first. */
  async listTemplates(): Promise<(Template & { id: string })[]> {
    const names = await readdir(join(this.#folder, 'templates')).catch(ifMissing([]));
    const templates = await Promise.all(names.filter((name) => ID.test(name)).map(async (id) =>
      ({ ...await this.#readJson<SavedTemplate>('templates', id, 'template.json'), id })));
    return templates.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  saveContract({ file, ...details }: CreatedContract): Promise<string> {
    return this.#save('contracts', { 'output.docx': file, 'contract.json': toJson(details) });
  }

  readContractDetails(id: string): Promise<ContractDetails> {
    return this.#readJson<ContractDetails>('contracts', id, 'contract.json');
  }

  readContractFile(id: string): Promise<Uint8Array> {
    return this.#read('contracts', id, 'output.docx');
  }

  async readCompany(): Promise<CompanyData> {
    const text = await readFile(join(this.#folder, 'company.json'), 'utf8').catch(ifMissing(null));
    return text === null ? { projects: [], retainageSeen: [], pastContracts: [] } : JSON.parse(text) as CompanyData;
  }

  /** One update at a time, because each one starts from the result of the last. */
  updateCompany(added: NewCompanyData, options?: { isNewest: boolean }): Promise<void> {
    const update = this.#lastUpdate.then(async () => {
      const company = addToCompany(await this.readCompany(), added, options);
      const unfinished = join(this.#folder, 'unfinished', randomUUID());
      await mkdir(unfinished, { recursive: true });
      await writeFile(join(unfinished, 'company.json'), toJson(company), { flush: true });
      await rename(join(unfinished, 'company.json'), join(this.#folder, 'company.json'));
      await rm(unfinished, { recursive: true });
    });
    this.#lastUpdate = update.catch(() => {});
    return update;
  }

  async #save(kind: Kind, files: Record<string, Uint8Array | string>): Promise<string> {
    const id = randomUUID();
    const unfinished = join(this.#folder, 'unfinished', id);
    await mkdir(unfinished, { recursive: true });
    await mkdir(join(this.#folder, kind), { recursive: true });
    for (const [name, content] of Object.entries(files)) await writeFile(join(unfinished, name), content, { flush: true });
    await rename(unfinished, this.#pathOf(kind, id));
    return id;
  }

  async #read(kind: Kind, id: string, name: string): Promise<Uint8Array> {
    const content = await readFile(join(this.#pathOf(kind, id), name)).catch(ifMissing(null));
    if (!content) throw new ContractError('NOT_FOUND', NOT_FOUND[kind]);
    return content;
  }

  async #readJson<T>(kind: Kind, id: string, name: string): Promise<T> {
    return JSON.parse(new TextDecoder().decode(await this.#read(kind, id, name))) as T;
  }

  /** Ids come from outside, so only our own format can become a path. */
  #pathOf(kind: Kind, id: string): string {
    if (!ID.test(id)) throw new ContractError('NOT_FOUND', NOT_FOUND[kind]);
    return join(this.#folder, kind, id);
  }
}

const toJson = (value: unknown) => JSON.stringify(value, null, 2);

const ifMissing = <T>(fallback: T) => (error: NodeJS.ErrnoException): T => {
  if (error.code === 'ENOENT') return fallback;
  throw error;
};
