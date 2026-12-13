import { describe, expect, test } from 'vitest';
import type { CompanyData, Project } from '../template/setup.ts';
import { addToCompany, nextNumber } from './company.ts';

const EMPTY: CompanyData = { projects: [], retainageSeen: [], pastContracts: [] };
const lakewood: Project = {
  name: 'Lakewood Elementary School Addition', number: 'NB-2026-047', address: '8800 Lakewood Ranch Road', owner: 'Coastal County School Board',
  highestSubcontractNumber: 'NB-2026-047-SC-005',
};
const withProject = (company: CompanyData, changes: Partial<Project>) =>
  addToCompany(company, { projects: [{ ...lakewood, ...changes }], pastContracts: [] }).projects;

describe('projects', () => {
  const known = { ...EMPTY, projects: [lakewood] };

  test('a new project is added, and one without a name and number is not', () => {
    expect(withProject(known, { name: 'Harbor Clinic', number: 'NB-2026-050' }).map(({ number }) => number)).toEqual(['NB-2026-047', 'NB-2026-050']);
    expect(withProject(known, { name: null, number: null })).toEqual([lakewood]);
  });

  test.each([
    ['higher', 'NB-2026-047-SC-006', 'NB-2026-047-SC-006'],
    ['lower', 'NB-2026-047-SC-004', 'NB-2026-047-SC-005'],
    ['higher with more digits', 'NB-2026-047-SC-100', 'NB-2026-047-SC-100'],
    ['missing', null, 'NB-2026-047-SC-005'],
  ])('a %s subcontract number keeps the highest', (_case, number, highest) => {
    expect(withProject(known, { highestSubcontractNumber: number })).toEqual([{ ...lakewood, highestSubcontractNumber: highest }]);
  });

  test('a known project gets the details that were missing', () => {
    const incomplete = { ...EMPTY, projects: [{ ...lakewood, number: null, owner: null }] };

    expect(withProject(incomplete, {})).toEqual([lakewood]);
  });

  test('a project number in another letter case is the same project, and a template does not replace its details', () => {
    expect(withProject(known, { name: 'Lakewood', number: 'nb-2026-047', owner: 'Someone Else' })).toEqual([lakewood]);
  });

  test('the newest details replace the known ones, and a missing one does not', () => {
    const newest = { ...lakewood, name: 'Lakewood Addition', address: null, highestSubcontractNumber: 'NB-2026-047-SC-002' };
    const { projects } = addToCompany(known, { projects: [newest], pastContracts: [] }, { isNewest: true });

    expect(projects).toEqual([{ ...lakewood, name: 'Lakewood Addition' }]);
  });
});

describe('retainage', () => {
  const past = { number: 'NB-2026-047-SC-005', project: lakewood.name, retainage: 'five percent (5%)' };
  const add = (company: CompanyData, ...pastContracts: CompanyData['pastContracts']) => addToCompany(company, { projects: [], pastContracts });

  test('the same contract counts once, and another one counts again', () => {
    const once = add(add(EMPTY, past), past);
    expect(once.retainageSeen).toEqual([{ value: past.retainage, project: past.project, contracts: 1 }]);

    expect(add(once, { ...past, number: 'NB-2026-047-SC-004' }).retainageSeen).toEqual([{ value: past.retainage, project: past.project, contracts: 2 }]);
  });
});

test.each([
  ['NB-2026-047-SC-005', 'NB-2026-047-SC-006'],
  ['NB-2026-047-SC-099', 'NB-2026-047-SC-100'],
  ['NB-2026-047-SC-999', 'NB-2026-047-SC-1000'],
  ['SC-9-A', 'SC-10-A'],
  ['Subcontract', null],
  [null, null],
])('the number after %s is %s', (highest, next) => {
  expect(nextNumber(highest)).toBe(next);
});
