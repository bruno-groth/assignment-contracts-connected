import { createHash } from 'node:crypto';
import { catalog } from '../catalog/catalog.ts';
import { ContractError } from '../contract/errors.ts';
import { parseAmount, parseDate, parsePercent } from '../contract/formats.ts';
import { readContract } from '../contract/reader.ts';
import { fillContract, writeValue } from './filler.ts';
import { expectedContract, proveOutput } from './proof.ts';
import type { Template } from './setup.ts';

export interface CreatedContract {
  file: Uint8Array;
  /** True when nothing is missing. */
  ready: boolean;
  missing: { code: string; label: string }[];
  /** As written in the contract, with the amount in words. */
  values: { code: string; label: string; value: string }[];
  wording: { paragraphs: number };
}

/** Fills a saved template and proves the result. A missing value keeps its label. Throws ContractError. */
export async function createContract(file: Uint8Array, template: Template, typed: Record<string, string | null>): Promise<CreatedContract> {
  if (createHash('sha256').update(file).digest('hex') !== template.fingerprint) {
    throw new ContractError('TEMPLATE_CHANGED', 'This template was changed outside the app, so it cannot be used. Please set it up again from your contracts.');
  }
  const values = checkValues(template, typed);
  const { places, fields } = template;
  const expected = expectedContract(readContract(file), places, values);
  const replacements = places.flatMap((place) => {
    const value = values.get(place.code);
    return value === undefined ? [] : [{ ...place, newText: writeValue(place.code, place.form, value) }];
  });
  const output = await fillContract(file, replacements, expected.title);
  proveOutput(output, expected);

  const missing = fields.filter(({ code }) => !values.has(code)).map(({ code, label }) => ({ code, label }));
  return {
    file: output,
    ready: missing.length === 0,
    missing,
    values: writtenValues(template, values),
    wording: { paragraphs: expected.paragraphs.length },
  };
}

function writtenValues({ fields, places }: Template, values: ReadonlyMap<string, string>): CreatedContract['values'] {
  return fields.flatMap(({ code, label }) => {
    const value = values.get(code);
    if (value === undefined) return [];
    const written = [{ code, label, value }];
    if (places.some((place) => place.code === code && place.form === 'words')) {
      const inWords = catalog.find((field) => field.code === 'scope_amount_in_words');
      written.push({ code: 'scope_amount_in_words', label: inWords?.label ?? '', value: writeValue(code, 'words', value) });
    }
    return written;
  });
}

// ---------------------------------------------------------------------------
// Values as she typed them
// ---------------------------------------------------------------------------

const TYPED_VALUES: Record<string, { parse: (text: string) => unknown; message: string }> = {
  date: { parse: parseDate, message: 'Enter a date such as July 13, 2026 or 7/13/2026.' },
  currency: { parse: parseAmount, message: 'Enter an amount such as $638,000.00. It must be above $0 and below $1 billion.' },
  percentage: { parse: parsePercent, message: 'Enter a whole number from 0 to 100, such as 5%.' },
};
const START_DATE = 'project_estimated_start_date';
const END_DATE = 'project_estimated_end_date';

/** The values in the format of the contract. Fields without a value are left out. */
function checkValues({ fields }: Template, typed: Record<string, string | null>): Map<string, string> {
  const values = new Map<string, string>();
  const fieldMessages: Record<string, string> = {};
  for (const { code, type } of fields) {
    // A pasted line break would start a new paragraph in the contract.
    const text = (typed[code] ?? '').replace(/\s+/g, ' ').trim();
    if (text === '') continue;
    const message = messageFor(type, text);
    if (message) fieldMessages[code] = message;
    else values.set(code, writeValue(code, 'exact', text));
  }

  const [start, end] = [START_DATE, END_DATE].map((code) => parseDate(values.get(code) ?? ''));
  if (start && end && start >= end) {
    fieldMessages[START_DATE] = 'The start date must be before the completion date.';
    fieldMessages[END_DATE] = 'The completion date must be after the start date.';
  }

  const refused = fields.filter(({ code }) => code in fieldMessages);
  if (refused.length > 0) {
    throw new ContractError('INVALID_VALUE', `Please check: ${refused.map(({ label }) => label).join(', ')}.`, {
      fields: refused.map(({ code }) => code), fieldMessages,
    });
  }
  return values;
}

function messageFor(type: string, text: string): string | null {
  const typedValue = TYPED_VALUES[type];
  if (typedValue) return typedValue.parse(text) === null ? typedValue.message : null;
  // Brackets mark what is still missing, so a value with them could look like an empty field.
  if (/[[\]]/.test(text)) return 'Enter this without square brackets.';
  if (/\p{C}/u.test(text)) return 'This has a hidden character. Please type it instead of pasting it.';
  return null;
}
