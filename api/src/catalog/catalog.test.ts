import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { catalog, type Field } from './catalog.ts';

const original = JSON.parse(
  readFileSync(new URL('../../../.claude/context/challenge/catalog.json', import.meta.url), 'utf8'),
) as { merge_fields: Field[] };

test('the catalog keeps the 24 original fields unchanged and adds only retainage and effective date', () => {
  const originalCodes = new Set(original.merge_fields.map((field) => field.code));
  const added = catalog.filter((field) => !originalCodes.has(field.code));

  expect(originalCodes.size).toBe(24);
  expect(catalog.filter((field) => originalCodes.has(field.code))).toEqual(original.merge_fields);
  expect(added.map(({ code, label, type }) => ({ code, label, type }))).toEqual(
    expect.arrayContaining([
      { code: 'scope_retainage_percentage', label: 'Retainage', type: 'percentage' },
      { code: 'scope_effective_date', label: 'Effective Date', type: 'date' },
    ]),
  );
  expect(added).toHaveLength(2);
});
