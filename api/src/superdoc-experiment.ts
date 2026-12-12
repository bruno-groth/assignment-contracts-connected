// Task 1 experiment: can SuperDoc fill our contracts in place without changing
// anything else? Run it with:
//   docker compose run --rm api npm run experiment -w api
// Nothing else depends on this file. Delete it together with
// web/src/SuperdocExperiment.vue when it is no longer needed.
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSuperDocClient, type SuperDocDocument } from '@superdoc/sdk';
import { strFromU8, unzipSync } from 'fflate';

const ROOT = new URL('../../', import.meta.url).pathname;
const SOURCE = join(ROOT, '.claude/context/challenge/docs/subcontract-palmetto-drywall.docx');
const OUTPUT = join(ROOT, 'data/superdoc-experiment.docx');

interface Replacement {
  name: string;
  part: 'word/document.xml' | 'word/header1.xml' | 'word/footer1.xml';
  from: string;
  to: string;
}

// The brief gives only the subcontractor's name. The other values are fake. The
// real retainage is also 5%, which would not prove that anything was replaced.
const REPLACEMENTS: Replacement[] = [
  { name: 'header number', part: 'word/header1.xml', from: 'NB-2026-047-SC-005', to: 'TEST-0001' },
  { name: 'footer name', part: 'word/footer1.xml', from: 'Palmetto Drywall & Framing Co.', to: 'Bayside Concrete Co.' },
  { name: 'signature name', part: 'word/document.xml', from: 'PALMETTO DRYWALL & FRAMING CO.', to: 'BAYSIDE CONCRETE CO.' },
  { name: 'retainage', part: 'word/document.xml', from: 'five percent (5%)', to: 'ninety-nine percent (99%)' },
];
const TITLE = { from: 'Subcontract NB-2026-047-SC-005', to: 'Subcontract TEST-0001' };

// ---------------------------------------------------------------------------
// Filling, with SuperDoc
// ---------------------------------------------------------------------------

async function replaceOnce(doc: SuperDocDocument, { name, part, from, to }: Replacement): Promise<void> {
  const parts = await doc.headerFooters.parts.list({});
  const headerOrFooter = parts.items.find((item) => item.partPath.endsWith(part.replace('word/', '')));
  if (part !== 'word/document.xml' && !headerOrFooter) throw new Error(`${name}: ${part} was not listed.`);

  const match = await doc.query.match({
    select: { type: 'text', pattern: from, caseSensitive: true },
    in: headerOrFooter
      ? { kind: 'story', storyType: 'headerFooterPart', refId: headerOrFooter.refId }
      : { kind: 'story', storyType: 'body' },
    require: 'exactlyOne',
  });
  const item = match.items[0];
  if (item?.matchKind !== 'text') throw new Error(`${name}: no text match.`);

  // No expectedRevision: the SDK session counts 0, 1, 2 and rejects the
  // evaluatedRevision that query.match returns. Nothing else edits this session.
  const { receipt } = await doc.replace({ target: item.target, text: to }, { changeMode: 'direct' });
  if (!receipt.success) throw new Error(`${name}: ${JSON.stringify(receipt)}`);
  console.log(`  replaced ${name}: "${from}" -> "${to}"`);
}

async function updateTitle(doc: SuperDocDocument): Promise<void> {
  const before = await doc.documentProperties.get({});
  if (before.title !== TITLE.from) throw new Error(`Unexpected title: ${before.title}`);
  const receipt = await doc.documentProperties.update({ properties: { title: TITLE.to } });
  if (!receipt.success) throw new Error(`title: ${JSON.stringify(receipt)}`);
  console.log(`  replaced title: "${TITLE.from}" -> "${TITLE.to}"`);
}

async function fill(): Promise<void> {
  // The SDK keeps working copies of the contract here, and the folder outlives
  // the client, so it must always be deleted.
  const stateDir = await mkdtemp(join(tmpdir(), 'superdoc-'));
  try {
    const client = createSuperDocClient({ stateDir, env: { ...process.env, SUPERDOC_TELEMETRY: '0' } });
    try {
      await client.connect();
      const doc = await client.open({ doc: SOURCE });
      try {
        for (const replacement of REPLACEMENTS) await replaceOnce(doc, replacement);
        await updateTitle(doc);
        await doc.save({ out: OUTPUT, force: true });
      } finally {
        await doc.close({ discard: true });
      }
    } finally {
      await client.dispose();
    }
    const left = await readdir(stateDir, { recursive: true });
    console.log(`  left in stateDir after close and dispose: ${left.join(', ') || 'nothing'}`);
  } finally {
    await rm(stateDir, { recursive: true, force: true });
  }
  console.log(`  stateDir still exists: ${existsSync(stateDir)}`);
  console.log(`  ~/.superdoc-cli exists: ${existsSync(join(homedir(), '.superdoc-cli'))}`);
}

// ---------------------------------------------------------------------------
// Checking, without SuperDoc
// ---------------------------------------------------------------------------

interface Element {
  name: string;
  attributes: Map<string, string>;
  children: (Element | string)[];
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, entity: string) => {
    if (/^#x/i.test(entity)) return String.fromCodePoint(Number.parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(Number(entity.slice(1)));
    return ENTITIES[entity] ?? whole;
  });
}

/** Enough XML for Word parts. Throws on anything it does not understand. */
function parseXml(xml: string): Element {
  const root: Element = { name: '#root', attributes: new Map(), children: [] };
  const stack = [root];
  const token = /<\?[^]*?\?>|<!--[^]*?-->|<\/([\w:.-]+)\s*>|<([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
  const source = xml.replace(/^﻿/, '');
  while (token.lastIndex < source.length) {
    const start = token.lastIndex;
    const match = token.exec(source);
    const parent = stack.at(-1);
    if (!match || !parent) throw new Error(`Unreadable XML at ${start}: ${source.slice(start, start + 60)}`);
    const [, closing, opening, attributeText = '', selfClosing, text] = match;
    if (closing) {
      if (parent.name !== closing) throw new Error(`Expected </${parent.name}>, found </${closing}>`);
      stack.pop();
    } else if (opening) {
      const attributes = new Map<string, string>();
      for (const [, name = '', double, single] of attributeText.matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
        attributes.set(name, decode(double ?? single ?? ''));
      }
      const element: Element = { name: opening, attributes, children: [] };
      parent.children.push(element);
      if (!selfClosing) stack.push(element);
    } else if (text && (text.trim() || /^(w:t|w:instrText)$/.test(parent.name))) {
      parent.children.push(decode(text));
    }
  }
  const top = root.children.find((child): child is Element => typeof child !== 'string');
  if (stack.length !== 1 || !top) throw new Error('Incomplete XML.');
  return top;
}

function serialize(node: Element | string): string {
  if (typeof node === 'string') return node;
  const attributes = [...node.attributes].sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, value]) => ` ${key}="${value}"`);
  return `<${node.name}${attributes.join('')}>${node.children.map(serialize).join('')}</${node.name}>`;
}

const elements = (node: Element) => node.children.filter((child): child is Element => typeof child !== 'string');
const child = (node: Element, name: string) => elements(node).find((item) => item.name === name);

/** One character, tab, field mark or other inline item, with the formatting of its run. */
interface Atom {
  value: string;
  isCharacter: boolean;
  formatting: string;
}

function paragraphAtoms(paragraph: Element): Atom[] {
  return elements(paragraph).flatMap((item): Atom[] => {
    if (item.name === 'w:pPr') return [];
    if (item.name !== 'w:r') return [{ value: serialize(item), isCharacter: false, formatting: '' }];
    const properties = child(item, 'w:rPr');
    const formatting = properties ? serialize(properties) : '';
    return elements(item).flatMap((content): Atom[] => {
      if (content.name === 'w:rPr') return [];
      if (content.name !== 'w:t') return [{ value: serialize(content), isCharacter: false, formatting }];
      return content.children.join('').split('').map((value) => ({ value, isCharacter: true, formatting }));
    });
  });
}

function paragraphsOf(node: Element): Element[] {
  return elements(node).flatMap((item) => (item.name === 'w:p' ? [item] : paragraphsOf(item)));
}

const atomText = (atoms: Atom[]) => atoms.map((atom) => (atom.isCharacter ? atom.value : '￼')).join('');
const describeRuns = (paragraph: Element) =>
  elements(paragraph)
    .filter((item) => item.name === 'w:r')
    .map((run) => `[${elements(run).map((item) => (item.name === 'w:t' ? JSON.stringify(item.children.join('')) : item.name)).join(' ')}]`)
    .join(' ');

/** Puts the expected new value into the source atoms. Returns how often the old value was found. */
function applyReplacement(atoms: Atom[], { name, from, to }: Replacement): number {
  const index = atomText(atoms).indexOf(from);
  if (index === -1) return 0;
  const replaced = atoms.slice(index, index + from.length);
  const formatting = replaced[0]?.formatting ?? '';
  if (replaced.some((atom) => atom.formatting !== formatting)) throw new Error(`${name}: mixed formatting in the source.`);
  atoms.splice(index, from.length, ...to.split('').map((value) => ({ value, isCharacter: true, formatting })));
  return 1;
}

export interface Report {
  /** Anything that breaks acceptance criterion 4. */
  problems: string[];
  /** Differences that do not change text, formatting or structure. */
  harmless: string[];
}

/** Compares everything except the content of paragraphs, which compareParagraphs handles. */
function compareTrees(before: Element, after: Element, path: string, changes: string[]): void {
  if (before.name !== after.name) {
    changes.push(`${path}: <${before.name}> became <${after.name}>`);
    return;
  }
  for (const key of new Set([...before.attributes.keys(), ...after.attributes.keys()])) {
    const [old, current] = [before.attributes.get(key), after.attributes.get(key)];
    if (old === current) continue;
    const kind = old === undefined ? 'added' : current === undefined ? 'removed' : 'changed';
    changes.push(`attribute ${kind}: ${before.name}@${key}${kind === 'changed' ? ` "${old}" -> "${current}"` : ''}`);
  }
  if (before.name === 'w:p') return;
  const [old, current] = [before.children, after.children];
  if (old.length !== current.length) {
    const names = (items: (Element | string)[]) => items.map((item) => (typeof item === 'string' ? '#text' : item.name)).join(',');
    changes.push(`${path}/${before.name}: children ${old.length} -> ${current.length} (${names(old).slice(0, 300)} -> ${names(current).slice(0, 300)})`);
    return;
  }
  old.forEach((item, index) => {
    const other = current[index];
    if (typeof item === 'string' || typeof other === 'string' || !other) {
      if (item !== other) changes.push(`${path}/${before.name}: text ${JSON.stringify(item)} -> ${JSON.stringify(other)}`);
    } else {
      compareTrees(item, other, `${path}/${before.name}[${index}]`, changes);
    }
  });
}

function compareParagraphs(part: string, before: Element, after: Element, replacements: Replacement[], report: Report): void {
  const [old, current] = [paragraphsOf(before), paragraphsOf(after)];
  if (old.length !== current.length) report.problems.push(`${part}: ${old.length} paragraphs became ${current.length}`);

  const expected = old.map(paragraphAtoms);
  for (const replacement of replacements) {
    const found = expected.reduce((count, atoms) => count + applyReplacement(atoms, replacement), 0);
    if (found !== 1) report.problems.push(`${replacement.name}: expected one place in ${part}, found ${found}`);
  }

  expected.forEach((atoms, index) => {
    const [source, output] = [old[index], current[index]];
    if (!source || !output) return;
    const where = `${part} paragraph ${index}`;
    const actual = paragraphAtoms(output);

    if (atomText(atoms) !== atomText(actual)) {
      report.problems.push(`${where}: text is ${JSON.stringify(atomText(actual))}, expected ${JSON.stringify(atomText(atoms))}`);
    } else {
      const inline = atoms.findIndex((atom, position) => atom.value !== actual[position]?.value);
      if (inline !== -1) report.problems.push(`${where}: ${atoms[inline]?.value} became ${actual[inline]?.value}`);
      atoms.forEach((atom, position) => {
        const formatting = actual[position]?.formatting;
        if (atom.formatting === formatting) return;
        report.problems.push(`${where}: run formatting of ${atom.value} at ${position}: ${atom.formatting || 'none'} became ${formatting || 'none'}`);
      });
    }

    const [oldProperties, newProperties] = [source, output].map((item) => child(item, 'w:pPr')).map((item) => (item ? serialize(item) : 'none'));
    if (oldProperties !== newProperties) report.problems.push(`${where}: paragraph properties ${oldProperties} became ${newProperties}`);

    const [oldRuns, newRuns] = [describeRuns(source), describeRuns(output)];
    const isFilled = atomText(paragraphAtoms(source)) !== atomText(atoms);
    if (isFilled || oldRuns !== newRuns) report.harmless.push(`${where}, runs before: ${oldRuns}\n      runs after:  ${newRuns}`);
  });
}

const isHarmless = (change: string) => /^attribute added: w:(p|tr)@w14:(paraId|textId)$/.test(change);

export function compareContracts(source: Uint8Array, output: Uint8Array, replacements: Replacement[]): Report {
  const report: Report = { problems: [], harmless: [] };
  const [before, after] = [unzipSync(source), unzipSync(output)];

  for (const part of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const [old, current] = [before[part], after[part]];
    if (!old || !current) {
      const content = current && /\.(xml|rels)$/.test(part) ? `: ${strFromU8(current).slice(0, 600)}` : '';
      report.problems.push(`${part}: part ${old ? 'removed' : 'added'}${content}`);
      continue;
    }
    if (Buffer.from(old).equals(Buffer.from(current))) continue;
    if (!/\.(xml|rels)$/.test(part)) {
      report.problems.push(`${part}: binary content changed`);
      continue;
    }

    const [oldTree, newTree] = [parseXml(strFromU8(old)), parseXml(strFromU8(current))];
    const changes: string[] = [];
    compareTrees(oldTree, newTree, '', changes);
    if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(part)) {
      compareParagraphs(part, oldTree, newTree, replacements.filter((item) => item.part === part), report);
    }
    if (changes.length === 0) report.harmless.push(`${part}: only the serialisation differs outside paragraph content`);
    if (part === 'docProps/core.xml') {
      const expected = `/cp:coreProperties[0]/dc:title: text ${JSON.stringify(TITLE.from)} -> ${JSON.stringify(TITLE.to)}`;
      const index = changes.indexOf(expected);
      if (index === -1) report.problems.push(`${part}: the title was not updated as expected`);
      else changes.splice(index, 1);
    }
    for (const change of new Set(changes)) {
      const count = changes.filter((item) => item === change).length;
      (isHarmless(change) ? report.harmless : report.problems).push(`${part}: ${change}${count > 1 ? ` (x${count})` : ''}`);
    }
  }
  return report;
}

// ---------------------------------------------------------------------------

if (import.meta.main) {
  await mkdir(join(ROOT, 'data'), { recursive: true });
  console.log('Filling with SuperDoc');
  await fill();

  console.log('\nChecking the saved file without SuperDoc');
  const [source, output] = await Promise.all([readFile(SOURCE), readFile(OUTPUT)]);
  const { problems, harmless } = compareContracts(source, output, REPLACEMENTS);
  console.log(`Harmless differences: ${harmless.length}`);
  for (const line of harmless) console.log(`  - ${line}`);
  console.log(`Differences to look at: ${problems.length}`);
  for (const line of problems) console.log(`  - ${line}`);
}
