import { describe, expect, test } from 'vitest';
import {
  answerToGoBackTo, canKeepOwnText, cleanPasted, clearestPlace, fieldsWithoutPlace, firstAnswers, inOrder, isLeftOut, isUnanswered, markDifference, markPlace, mustExplainDifference,
  openItems, pagePart, refusalOf, rowOrder, splitSentences, unusedDrafts, whichOne, withAccepted, withClause, withField, withoutOldChoices, withPlace,
} from './answers';
import type { Answers, Clause, Place, Review, ReviewedField, SharedPlace } from './types';

const BODY = 'word/document.xml';
const NONE: Answers = { fields: [], placeChoices: [], clauseChoices: [] };

function placeIn(sentence: string, text: string, index = 0, part = BODY): Place {
  const start = sentence.indexOf(text);
  return { part, index, start, end: start + text.length, text, sentence };
}
const field = (code: string, changes: Partial<ReviewedField> = {}): ReviewedField =>
  ({ code, label: code, optional: false, sourceText: 'x', status: 'found', places: [], suggestion: null, ...changes });
const missing = (code: string, changes: Partial<ReviewedField> = {}) => field(code, { sourceText: null, status: 'not_found', ...changes });
const shared = (place: Place, choice: string | null = null): SharedPlace =>
  ({ ...place, options: [{ code: 'start', label: 'Start' }, { code: 'effective', label: 'Effective' }], choice });
const clause = (index: number, choice: number | null = null): Clause => ({ part: BODY, index, texts: [], choice, looksLikeValue: false });
const review = (changes: Partial<Review>): Review => ({ fields: [], sharedPlaces: [], clauses: [], fixedDates: [], problem: null, ...changes });

describe('her answers', () => {
  test('what was found is her first answer, and what was not found stays open', () => {
    const fields = [field('name', { sourceText: 'Palmetto' }), missing('owner'), field('dba', { sourceText: null, status: 'not_in_contracts' })];

    expect(firstAnswers(review({ fields }))).toEqual({ ...NONE, fields: [{ code: 'name', sourceText: 'Palmetto' }, { code: 'dba', sourceText: null }] });
  });

  test('a new answer replaces the old one for the same field, place or clause only', () => {
    const [first, second] = [shared(placeIn('on May 11', 'May 11', 2)), shared(placeIn('on May 11', 'May 11', 3))];
    const twice = withField(withField(withField(NONE, { code: 'a', sourceText: '1' }), { code: 'b', sourceText: '2' }), { code: 'a', sourceText: null });
    const placed = withPlace(withPlace(withPlace(NONE, first, 'start'), second, 'start'), first, 'effective');
    const chosen = withClause(withClause(withClause(NONE, clause(23), 1), clause(26), 1), clause(23), 0);

    expect(twice.fields).toEqual([{ code: 'b', sourceText: '2' }, { code: 'a', sourceText: null }]);
    expect(placed.placeChoices.map(({ index, code }) => [index, code])).toEqual([[3, 'start'], [2, 'effective']]);
    expect(chosen.clauseChoices.map(({ index, contract }) => [index, contract])).toEqual([[26, 1], [23, 0]]);
    expect(NONE).toEqual({ fields: [], placeChoices: [], clauseChoices: [] });
  });

  test('choices that the last check did not use are dropped, so they cannot come back unseen', () => {
    const [kept, gone] = [shared(placeIn('on May 11', 'May 11', 2), 'start'), shared(placeIn('on May 11', 'May 11', 3), 'start')];
    const answers = [kept, gone].reduce((all, place) => withPlace(all, place, 'start'), withClause(withClause(NONE, clause(23), 1), clause(26), 1));

    expect(withoutOldChoices(answers, review({ sharedPlaces: [kept], clauses: [clause(23, 1)] }))).toEqual({
      fields: [], placeChoices: [{ part: BODY, index: 2, start: 3, code: 'start' }], clauseChoices: [{ part: BODY, index: 23, contract: 1 }],
    });
  });
});

describe('a text that was refused', () => {
  const FILE = 'palmetto.docx';
  const refusal = (code: string, sourceText: string) => refusalOf(missing(code, { sourceText }), [
    field('name', { places: [placeIn('between Northgate and Palmetto Drywall, with offices', 'Palmetto Drywall')] }),
  ], FILE);

  test.each([
    ['scope_amount', 'Northgate Builders', 'This is not an amount.', '$250,000.00'],
    ['scope_amount', 'March 9, 2026', 'This is not an amount.', '$250,000.00'],
    ['scope_amount', '$956,200', 'Paste the whole amount', '$250,000.00'],
    ['scope_amount', 'Nine Hundred Dollars', 'Paste the whole amount', '$250,000.00'],
    ['scope_effective_date', 'Northgate Builders', 'This is not a date.', 'March 9, 2026'],
    ['scope_effective_date', 'March 9', 'Paste the whole date', 'March 9, 2026'],
    ['scope_retainage_percentage', '$5.00', 'This is not a retainage rate.', 'five percent (5%)'],
    ['scope_retainage_percentage', '5%', 'Paste the whole retainage rate', 'five percent (5%)'],
  ])('%s: "%s" gets an example, without saying that it is missing', (code, text, start, example) => {
    const message = refusal(code, text) ?? '';
    expect(message.startsWith(start)).toBe(true);
    expect(message).toContain(`such as ${example}.`);
  });

  test.each([
    ['scope_amount', '$1,200.00'], ['scope_effective_date', 'March 10, 2026'], ['scope_effective_date', '3/10/2026'],
    ['scope_retainage_percentage', 'twenty-five percent (25%)'], ['project_name', 'Harbor Clinic'],
  ])('%s: "%s" could be right, so it is missing', (code, text) => {
    expect(refusal(code, text)).toBe(`We couldn't find "${text}" in ${FILE}. Copy the whole text exactly as it is written there.`);
  });

  test('a text that is or can be somewhere else in the contract is not called missing', () => {
    expect(refusal('project_name', 'Northgate')).toContain(`"Northgate" is in ${FILE}, but`);
    expect(refusal('selling_company_default_signer_title', 'Manager')).toContain('after "Title:"');
    expect(refusalOf(missing('project_name'), [], FILE)).toBeNull();
    expect(refusalOf(field('project_name'), [], FILE)).toBeNull();
  });

  test('the last answer that worked stays available after two refused texts', () => {
    const answered = (sourceText: string): Answers => ({ ...NONE, fields: [{ code: 'scope_name', sourceText, keepAsIs: true }] });
    const refused = (sourceText: string) => missing('scope_name', { sourceText });
    const found = field('scope_name', { sourceText: 'Electrical', places: [placeIn('Electrical Work', 'Electrical')] });

    let accepted = withAccepted({}, answered('Electrical'), [found]);
    accepted = withAccepted(accepted, answered('wrong'), [refused('wrong')]);
    accepted = withAccepted(accepted, answered('wrong again'), [refused('wrong again')]);

    expect(answerToGoBackTo(refused('wrong again'), accepted)).toEqual({ code: 'scope_name', sourceText: 'Electrical', keepAsIs: true });
    expect(answerToGoBackTo(found, accepted)).toBeNull();
    expect(answerToGoBackTo(refused('wrong'), {})).toBeNull();
    expect(answerToGoBackTo({ ...refused('ELECTRICAL'), suggestion: 'Electrical' }, accepted)).toBeNull();
  });
});

describe('what still needs her', () => {
  const optional = missing('selling_company_dba', { optional: true });

  test('an optional field is fine when nobody mentions it, but not with a text that was not found or when wording differs', () => {
    expect([isLeftOut(optional), isUnanswered(optional)]).toEqual([true, false]);
    expect(isUnanswered({ ...optional, sourceText: 'Not there' })).toBe(true);
    const asked = { ...optional, optional: false };
    expect([isUnanswered(asked), mustExplainDifference(asked), mustExplainDifference(missing('scope_name'))]).toEqual([true, true, false]);
  });

  test('a field whose only places were all given to another field is listed, but not while a place is open', () => {
    const [first, second] = [placeIn('on May 11', 'May 11', 2), placeIn('on May 11', 'May 11', 3)];
    const fields = [field('start', { places: [first, second] }), field('effective', { places: [first, second] })];
    const emptied = (...choices: (string | null)[]) =>
      fieldsWithoutPlace(review({ fields, sharedPlaces: [shared(first, choices[0]), shared(second, choices[1])] })).map(({ code }) => code);

    expect(emptied('effective', 'effective')).toEqual(['start']);
    expect(emptied('effective', null)).toEqual([]);
    expect(emptied('effective', 'start')).toEqual([]);
  });

  test('every kind of open item is listed in the order of the screen', () => {
    const open = review({
      problem: { code: 'VALUE_UNCLEAR', message: 'x' },
      fields: [field('done'), field('name', { suggestion: 'Palmetto Co.' }), missing('owner'), optional],
      sharedPlaces: [shared(placeIn('on May 11', 'May 11', 2)), shared(placeIn('on May 11', 'May 11', 3), 'start')],
      clauses: [clause(23), clause(26, 0)],
    });

    expect(openItems(open, ['owner', 'name', 'done', 'selling_company_dba'], ' ').map(({ target }) => target)).toEqual([
      'setup-problem', 'setup-field-owner', 'setup-field-name', `setup-place-${BODY}-2-3`, `setup-clause-${BODY}-23`, 'setup-template-name',
    ]);
    expect(openItems(review({ fields: [field('done'), optional] }), ['done'], 'Subcontract')).toEqual([]);
  });

  test('a changed text that she did not use is listed, and an opened editor without a change is not', () => {
    const answers: Answers = { ...NONE, fields: [{ code: 'name', sourceText: 'Palmetto' }, { code: 'dba', sourceText: null }] };
    expect(unusedDrafts({ name: ' Palmetto\n', dba: '', owner: '', title: undefined }, answers)).toEqual([]);
    expect(unusedDrafts({ name: '', dba: 'Palmetto', owner: 'School Board' }, answers)).toEqual(['name', 'dba', 'owner']);

    const fields = [field('name'), missing('owner'), optional];
    const open = openItems(review({ fields }), ['name', 'owner', optional.code], 'Subcontract', ['name', 'owner', optional.code]);
    expect(open.map(({ target }) => target)).toEqual(['setup-field-name', 'setup-field-owner', 'setup-field-selling_company_dba']);
    expect(open.every(({ text }) => text.includes('not used yet'))).toBe(true);
  });

  test('her own text can be kept, except when other capital letters would be missed or when it was not found', () => {
    const suggested = (code: string, sourceText: string, changes: Partial<ReviewedField> = {}) =>
      field(code, { sourceText, suggestion: 'Palmetto Drywall', ...changes });

    expect(canKeepOwnText(suggested('selling_company_name', 'Palmetto'))).toBe(true);
    expect(canKeepOwnText(suggested('selling_company_name', 'PALMETTO DRYWALL'))).toBe(false);
    expect(canKeepOwnText(suggested('scope_name', 'PALMETTO DRYWALL'))).toBe(true);
    const notFound = suggested('scope_name', 'palmetto drywall', { status: 'not_found' });
    expect(canKeepOwnText(notFound)).toBe(false);
    expect(openItems(review({ fields: [notFound] }), [], 'Subcontract').map(({ text }) => text)).toEqual(['Confirm the capital letters of scope_name.']);
  });

  test('rows that need her come first and optional ones last', () => {
    const fields = [optional, field('found'), missing('owner'), field('name', { suggestion: 'Longer' })];
    const order = rowOrder(fields);

    expect(order).toEqual(['owner', 'name', 'found', 'selling_company_dba']);
    expect(inOrder(fields, order).map(({ code }) => code)).toEqual(order);
  });
});

describe('text from the contract', () => {
  test('a long sentence is cut at whole words around the value', () => {
    const sentence = '3.1 Subcontractor shall commence the Work on June 1, 2026 and shall achieve Substantial Completion of the Work no later than then.';
    const { before, marked, after } = markPlace(placeIn(sentence, 'June 1, 2026'), 20);

    expect(marked).toBe('June 1, 2026');
    expect(before).toMatch(/^… /);
    expect(after).toMatch(/ …$/);
    expect(sentence).toContain(`${before.slice(2)}${marked}${after.slice(0, -2)}`);
    for (const word of `${before.slice(2)} ${after.slice(0, -2)}`.trim().split(/\s+/)) expect(sentence.split(' ')).toContain(word);
  });

  test('a short sentence is shown whole', () => {
    expect(markPlace(placeIn('Date: 05/11/2026', '05/11/2026'))).toEqual({ before: 'Date: ', marked: '05/11/2026', after: '' });
  });

  test('the clearest place has the value as written, inside a sentence', () => {
    const title = placeIn('Palmetto Co.', 'Palmetto Co.');
    const capitals = placeIn('By: PALMETTO CO.', 'PALMETTO CO.', 1);
    const sentence = placeIn('between us and Palmetto Co., with offices', 'Palmetto Co.', 2);
    const best = (...places: Place[]) => clearestPlace(field('name', { sourceText: 'Palmetto Co.', places }));

    expect(best(title, capitals, sentence)).toBe(sentence);
    expect(best(title, capitals)).toBe(capitals);
    expect(best(title)).toBe(title);
    expect(best()).toBeUndefined();
  });

  test('equal paragraphs are told apart, and two places in one paragraph are not', () => {
    const [first, second] = [45, 47].map((index) => shared(placeIn('Title: President', 'President', index))) as [SharedPlace, SharedPlace];

    expect([whichOne([first, second], first), whichOne([first, second], second)]).toEqual(['first', 'second']);
    expect(whichOne([first, { ...first, start: 0 }], first)).toBeNull();
  });

  test.each([
    ['a changed word', ['Time is of the essence.', 'Time is not the essence.'], ['of', 'not']],
    ['an added word', ['Time is of the essence.', 'Time is strictly of the essence.'], ['', 'strictly']],
    ['a repeated word', ['a b', 'a b b'], ['', 'b']],
    ['three texts', ['pay 5% now', 'pay 10% now', 'pay 7% now'], ['5%', '10%', '7%']],
  ])('the difference is marked and nothing is lost: %s', (_case, texts, marked) => {
    const parts = markDifference(texts);

    expect(parts.map((part) => part.before + part.marked + part.after)).toEqual(texts);
    expect(parts.map((part) => part.marked)).toEqual(marked);
  });

  test('small helpers', () => {
    expect(splitSentences('One. / Two.')).toEqual(['One.', 'Two.']);
    expect(cleanPasted('  8800 Lakewood Ranch Road,\r\n  Sarasota ')).toBe('8800 Lakewood Ranch Road, Sarasota');
    expect(['word/header1.xml', 'word/footer2.xml', BODY].map((part) => pagePart({ part }))).toEqual(['header', 'footer', null]);
  });
});
