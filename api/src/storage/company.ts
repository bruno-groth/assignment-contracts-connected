import type { CompanyData, Project } from '../template/setup.ts';

export type NewCompanyData = Pick<CompanyData, 'projects' | 'pastContracts'>;

/**
 * Adds what a template or a downloaded contract showed. The details of a known project are only
 * completed, unless the new ones are the newest: then they replace the known ones.
 */
export function addToCompany(company: CompanyData, added: NewCompanyData, { isNewest = false } = {}): CompanyData {
  const projects = company.projects.map((project) => ({ ...project }));
  for (const project of added.projects) {
    if (project.name === null && project.number === null) continue;
    const known = projects.find((item) => isSameProject(item, project));
    if (!known) {
      projects.push({ ...project });
      continue;
    }
    const [first, second] = isNewest ? [project, known] : [known, project];
    Object.assign(known, {
      name: first.name ?? second.name,
      number: first.number ?? second.number,
      address: first.address ?? second.address,
      owner: first.owner ?? second.owner,
      highestSubcontractNumber: highestNumber(known.highestSubcontractNumber, project.highestSubcontractNumber),
    } satisfies Project);
  }

  // Another template from the same contracts must not count them again.
  const pastContracts = [...company.pastContracts];
  for (const contract of added.pastContracts) {
    const isCounted = contract.number !== null && pastContracts.some(({ number, project, retainage }) =>
      number === contract.number && project === contract.project && retainage === contract.retainage);
    if (!isCounted) pastContracts.push(contract);
  }
  return { projects, retainageSeen: countRetainage(pastContracts), pastContracts };
}

function countRetainage(contracts: CompanyData['pastContracts']): CompanyData['retainageSeen'] {
  const seen: CompanyData['retainageSeen'] = [];
  for (const { retainage, project } of contracts) {
    const known = seen.find((item) => item.value === retainage && item.project === project);
    if (known) known.contracts++;
    else seen.push({ value: retainage, project, contracts: 1 });
  }
  return seen;
}

export const isSameProject = (a: Pick<Project, 'name' | 'number'>, b: Pick<Project, 'name' | 'number'>) =>
  a.number !== null && b.number !== null ? a.number.toLowerCase() === b.number.toLowerCase() : a.name !== null && a.name === b.name;

const LAST_DIGITS = /\d+(?=\D*$)/;

// BigInt, because a number can have more digits than a JavaScript number keeps.
const lastNumber = (value: string | null) => BigInt(LAST_DIGITS.exec(value ?? '')?.[0] ?? -1);

/** The subcontract number that ends in the highest number, so that 100 comes after 99. */
export const highestNumber = (a: string | null, b: string | null) => (lastNumber(b) > lastNumber(a) ? b : a);

/** NB-2026-047-SC-006 after NB-2026-047-SC-005. Null when there is no number to continue from. */
export function nextNumber(highest: string | null): string | null {
  if (!highest || !LAST_DIGITS.test(highest)) return null;
  return highest.replace(LAST_DIGITS, (digits) => String(BigInt(digits) + 1n).padStart(digits.length, '0'));
}
