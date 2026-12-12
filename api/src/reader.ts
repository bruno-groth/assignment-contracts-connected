import { strFromU8, unzipSync } from 'fflate';

export interface Paragraph {
  /** Path inside the file, such as word/document.xml or word/header1.xml. */
  part: string;
  /** 0-based over every w:p in the part, including empty ones and table cells. */
  index: number;
  text: string;
}

export interface Contract {
  title: string;
  /** Only the paragraphs that have text: first the body, then footers and headers. */
  paragraphs: Paragraph[];
}

const BODY = 'word/document.xml';
const HEADER_OR_FOOTER = /^word\/(?:header|footer)\d*\.xml$/;
const PROPERTIES = 'docProps/core.xml';

/** Throws when the file is not a readable Word document. */
export function readContract(file: Uint8Array): Contract {
  const parts = unzipSync(file, {
    filter: ({ name }) => name === BODY || name === PROPERTIES || HEADER_OR_FOOTER.test(name),
  });
  if (!parts[BODY]) throw new Error(`The file has no ${BODY}.`);

  const names = [BODY, ...Object.keys(parts).filter((name) => HEADER_OR_FOOTER.test(name)).sort()];
  return {
    title: readTitle(textOf(parts[PROPERTIES])),
    paragraphs: names.flatMap((part) =>
      readParagraphs(textOf(parts[part]), rootOf(part))
        .map((text, index) => ({ part, index, text }))
        .filter(({ text }) => text.trim() !== ''),
    ),
  };
}

const rootOf = (part: string) => (part === BODY ? 'w:document' : part.startsWith('word/header') ? 'w:hdr' : 'w:ftr');
const textOf = (content: Uint8Array | undefined) => (content ? strFromU8(content) : '');

function readTitle(xml: string): string {
  return decode(/<dc:title(?:\s[^>]*)?>([^<]*)<\/dc:title>/.exec(xml)?.[1] ?? '');
}

/** Elements that stand for one character. w:ptab is the tab Word uses in headers and footers. */
const CHARACTERS: Record<string, string> = {
  'w:tab': '\t',
  'w:ptab': '\t',
  'w:br': '\n',
  'w:cr': '\n',
  'w:noBreakHyphen': '‑',
};

/** A Word field, such as a page number: an instruction, then the result Word last calculated. */
interface WordField {
  instruction: string;
  inResult: boolean;
}

const isPageNumber = (field: WordField) => /^\s*(?:PAGE|NUMPAGES)\b/i.test(field.instruction);

/**
 * Returns the text of every w:p in document order, including empty ones. Throws when the root is
 * not the expected one: with another namespace prefix, every paragraph would be missed.
 */
function readParagraphs(xml: string, expectedRoot: string): string[] {
  const texts: string[] = [];
  // Stacks, because a text box puts paragraphs inside a paragraph and fields can be nested.
  const open: number[] = [];
  const fields: WordField[] = [];
  let root: string | undefined;
  let isComplete = false;
  let element = '';
  let inProperties = false;

  const write = (text: string) => {
    const paragraph = open.at(-1);
    const isVisible = fields.every((field) => field.inResult && !isPageNumber(field));
    if (paragraph !== undefined && isVisible) texts[paragraph] += text;
  };
  const endField = () => {
    const field = fields.pop();
    if (field && isPageNumber(field)) write('#');
  };

  for (const token of tokens(xml)) {
    if (token.kind === 'text') {
      const field = fields.at(-1);
      if (element === 'w:t') write(token.text);
      if (element === 'w:instrText' && field) field.instruction += token.text;
      continue;
    }

    const { kind, name, attributes } = token;
    if (name === 'w:pPr') inProperties = kind === 'open';
    if (kind === 'open') {
      root ??= name;
      if (root !== expectedRoot) throw new Error(`Expected <${expectedRoot}>, found <${root}>.`);
      element = name;
      if (name === 'w:p') open.push(texts.push('') - 1);
      if (name === 'w:fldSimple') fields.push({ instruction: attribute(attributes, 'w:instr'), inResult: true });
      if (name === 'w:fldChar') {
        const type = attribute(attributes, 'w:fldCharType');
        const field = fields.at(-1);
        if (type === 'begin') fields.push({ instruction: '', inResult: false });
        if (type === 'separate' && field) field.inResult = true;
        if (type === 'end') endField();
      }
      // Inside w:pPr, w:tab defines a tab stop and is not text.
      const character = CHARACTERS[name];
      if (character && !inProperties) write(character);
    } else {
      element = '';
      if (name === expectedRoot) isComplete = true;
      if (name === 'w:p') open.pop();
      if (name === 'w:fldSimple') endField();
    }
  }
  if (root === undefined) throw new Error(`Expected <${expectedRoot}>, found nothing.`);
  // An unclosed page number field would have hidden all text after it.
  if (!isComplete || open.length > 0 || fields.length > 0) throw new Error('Incomplete XML.');
  return texts;
}

// ---------------------------------------------------------------------------
// Just enough XML for the parts of a Word file
// ---------------------------------------------------------------------------

type Token =
  | { kind: 'text'; text: string }
  | { kind: 'open' | 'close'; name: string; attributes: string };

const TOKEN =
  /<\?[^]*?\?>|<!--[^]*?-->|<!\[CDATA\[(?<raw>[^]*?)\]\]>|<(?<slash>\/?)(?<name>[\w:.-]+)(?<attributes>(?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(?<empty>\/?)>|(?<text>[^<]+)/y;

/** An empty element gives an open and a close. Throws instead of skipping text it cannot read. */
function* tokens(xml: string): Generator<Token> {
  const pattern = new RegExp(TOKEN);
  while (pattern.lastIndex < xml.length) {
    const start = pattern.lastIndex;
    const groups = pattern.exec(xml)?.groups;
    if (!groups) throw new Error(`Unreadable XML at ${start}.`);
    const { raw, slash, name, attributes = '', empty, text } = groups;
    if (raw !== undefined) yield { kind: 'text', text: raw };
    if (text !== undefined) yield { kind: 'text', text: decode(text) };
    if (name === undefined) continue;
    if (!slash) yield { kind: 'open', name, attributes };
    if (slash || empty) yield { kind: 'close', name, attributes: '' };
  }
}

function attribute(attributes: string, name: string): string {
  const match = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attributes);
  return decode(match?.[1] ?? match?.[2] ?? '');
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decode(text: string): string {
  return text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (hex) return String.fromCodePoint(Number.parseInt(hex, 16));
    if (decimal) return String.fromCodePoint(Number(decimal));
    return ENTITIES[name ?? ''] ?? whole;
  });
}
