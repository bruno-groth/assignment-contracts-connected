import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSuperDocClient, type SuperDocDocument } from '@superdoc/sdk';
import { catalog } from '../catalog/catalog.ts';
import { ContractError } from '../contract/errors.ts';
import type { Form, Place } from '../contract/finder.ts';
import {
  amountInWords, formatAmount, formatLongDate, formatRetainage, formatShortDate,
  parseAmount, parseDate, parsePercent,
} from '../contract/formats.ts';
import { readContract, type Contract } from '../contract/reader.ts';

export interface Replacement extends Pick<Place, 'part' | 'index' | 'start' | 'end'> {
  newText: string;
}

/** A place in a template. Its text is the label, such as [Subcontractor Name]. */
export interface TemplatePlace extends Place {
  code: string;
}

type Story = NonNullable<NonNullable<Parameters<SuperDocDocument['query']['match']>[0]>['in']>;

/** Start of the folder that holds contract copies while a file is filled. A killed process leaves it behind. */
export const TEMPORARY_FOLDER_PREFIX = 'contracts-connected-fill-';

/**
 * Returns a copy of the file with each place replaced and a new title. Places are positions in the
 * given file. It does not prove the result: compare the returned file with proof.ts.
 */
export async function fillContract(file: Uint8Array, replacements: Replacement[], title: string): Promise<Uint8Array> {
  // SuperDoc keeps working copies of the contract here, and the folder outlives its client.
  const folder = await mkdtemp(join(tmpdir(), TEMPORARY_FOLDER_PREFIX));
  try {
    const [source, output] = [join(folder, 'source.docx'), join(folder, 'output.docx')];
    await writeFile(source, file);
    await withDocument(source, folder, async (doc) => {
      await replaceAll(doc, readContract(file), replacements);
      const receipt = await doc.documentProperties.update({ properties: { title } });
      if (!receipt.success) throw new Error(`Title: ${JSON.stringify(receipt)}`);
      await doc.save({ out: output, force: true });
    });
    return new Uint8Array(await readFile(output));
  } catch (cause) {
    throw new ContractError('FILL_FAILED', 'The document could not be created. Nothing was saved. Please try again.', { cause });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function withDocument(source: string, stateDir: string, work: (doc: SuperDocDocument) => Promise<void>) {
  const client = createSuperDocClient({ stateDir, env: { ...process.env, SUPERDOC_TELEMETRY: '0' } });
  try {
    await client.connect();
    const doc = await client.open({ doc: source });
    try {
      await work(doc);
    } finally {
      await doc.close({ discard: true });
    }
  } finally {
    await client.dispose();
  }
}

async function replaceAll(doc: SuperDocDocument, contract: Contract, replacements: Replacement[]): Promise<void> {
  const stories = new Map<string, Story>([['word/document.xml', { kind: 'story', storyType: 'body' }]]);
  for (const { partPath, refId } of (await doc.headerFooters.parts.list({})).items) {
    stories.set(partPath, { kind: 'story', storyType: 'headerFooterPart', refId });
  }
  // From last to first, so that a replacement never moves the places still to come.
  const ordered = replacements.toSorted((a, b) => b.index - a.index || b.start - a.start);
  for (const replacement of ordered) await replaceOne(doc, stories.get(replacement.part), contract, replacement);
}

async function replaceOne(doc: SuperDocDocument, story: Story | undefined, contract: Contract, place: Replacement) {
  const where = `${place.part} paragraph ${place.index} at ${place.start}`;
  const paragraphs = contract.paragraphs.filter(({ part }) => part === place.part);
  const text = paragraphs.find(({ index }) => index === place.index)?.text.slice(place.start, place.end);
  if (!story || !text) throw new Error(`${where}: there is no such place.`);

  // SuperDoc finds text, not positions, so count how many times the same text comes earlier.
  const earlier = paragraphs.reduce((count, { index, text: paragraph }) => {
    if (index > place.index) return count;
    return count + paragraph.slice(0, index === place.index ? place.start : undefined).split(text).length - 1;
  }, 0);
  const { items } = await doc.query.match({ select: { type: 'text', pattern: text, caseSensitive: true }, in: story, require: 'any' });
  const item = items[earlier];
  if (item?.matchKind !== 'text') throw new Error(`${where}: SuperDoc did not find the text.`);
  const { start } = item.target;
  if (start.kind !== 'text' || start.offset !== place.start) throw new Error(`${where}: SuperDoc found another place.`);

  // No expectedRevision: the session rejects the revision that query.match returns.
  const { receipt } = await doc.replace({ target: item.target, text: place.newText }, { changeMode: 'direct' });
  if (!receipt.success) throw new Error(`${where}: ${JSON.stringify(receipt)}`);
}

/** The text of a value in one form, such as 07/13/2026 for July 13, 2026. Throws when it does not parse. */
export function writeValue(code: string, form: Form, value: string): string {
  const type = catalog.find((field) => field.code === code)?.type;
  const parsed = <T>(result: T | null): T => {
    if (result === null) throw new Error(`Not a valid ${type}: ${value}`);
    return result;
  };
  if (type === 'date') return (form === 'shortDate' ? formatShortDate : formatLongDate)(parsed(parseDate(value)));
  if (type === 'currency') return (form === 'words' ? amountInWords : formatAmount)(parsed(parseAmount(value)));
  if (type === 'percentage') return formatRetainage(parsed(parsePercent(value)));
  return form === 'uppercase' ? value.toUpperCase() : value;
}

/** Writes the values into the text of one paragraph. A place without a value keeps its label. */
export function fillText(text: string, places: TemplatePlace[], values: ReadonlyMap<string, string>): string {
  return places
    .toSorted((a, b) => b.start - a.start)
    .reduce((filled, { start, end, code, form }) => {
      const value = values.get(code);
      return value === undefined ? filled : filled.slice(0, start) + writeValue(code, form, value) + filled.slice(end);
    }, text);
}
