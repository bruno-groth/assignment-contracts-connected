// The logic behind "New contract" and "Check and download", without Vue.

export interface TemplateField {
  code: string;
  label: string;
  type: string;
}

export interface Template {
  id: string;
  name: string;
  fields: TemplateField[];
}

export interface Project {
  name: string | null;
  number: string | null;
  address: string | null;
  owner: string | null;
  highestSubcontractNumber: string | null;
  suggestedNumber: string | null;
}

export interface RetainageSeen {
  value: string;
  project: string | null;
  contracts: number;
}

/** GET /api/templates */
export interface Overview {
  templates: Template[];
  projects: Project[];
  retainageSeen: RetainageSeen[];
}

/** POST /api/contracts */
export interface ContractResult {
  id: string;
  ready: boolean;
  missing: { code: string; label: string }[];
  values: { code: string; label: string; value: string }[];
  wording: { paragraphs: number };
}

export const RETAINAGE = 'scope_retainage_percentage';
export const NUMBER = 'scope_contract_number';
const AMOUNT = 'scope_amount';
const AMOUNT_IN_WORDS = 'scope_amount_in_words';

const PROJECT_PARTS: Record<string, 'name' | 'number' | 'address' | 'owner'> = {
  project_name: 'name',
  project_number: 'number',
  project_location_address: 'address',
  project_owner_name: 'owner',
};

// ---------------------------------------------------------------------------
// What she entered
// ---------------------------------------------------------------------------

export interface ContractForm {
  /** Position in the known projects. Null until she picks one. */
  project: number | 'other' | null;
  /** One of the rates seen. Null until she picks one; nothing is picked for her. */
  retainage: string | 'other' | null;
  typed: Record<string, string>;
}

export function emptyForm(projects: Project[]): ContractForm {
  // With no known project there is nothing to pick, so the four fields are open.
  return { project: projects.length === 0 ? 'other' : null, retainage: null, typed: {} };
}

export function pickedProject(form: ContractForm, projects: Project[]): Project | null {
  return typeof form.project === 'number' ? (projects[form.project] ?? null) : null;
}

export function pickProject(form: ContractForm, choice: number | 'other', projects: Project[]): void {
  const suggested = pickedProject(form, projects)?.suggestedNumber;
  // The suggested number belongs to the project it was suggested for.
  if (choice !== form.project && suggested && form.typed[NUMBER]?.trim() === suggested) delete form.typed[NUMBER];
  form.project = choice;
}

/** The value as it is sent, or null when it is not entered yet. */
function enteredValue(code: string, form: ContractForm, projects: Project[]): string | null {
  const typed = form.typed[code]?.trim() || null;
  const part = PROJECT_PARTS[code];
  if (part) {
    if (form.project === null) return null;
    return pickedProject(form, projects)?.[part] ?? typed;
  }
  if (code === RETAINAGE) return form.retainage === 'other' ? typed : form.retainage;
  return typed;
}

export function valuesToSend(fields: TemplateField[], form: ContractForm, projects: Project[]): Record<string, string | null> {
  return Object.fromEntries(fields.map(({ code }) => [code, enteredValue(code, form, projects)]));
}

// ---------------------------------------------------------------------------
// The form
// ---------------------------------------------------------------------------

export const isProjectField = (code: string) => code in PROJECT_PARTS;

/** Project fields she has to type: all of them for another project, or what is not known about a known one. */
export function projectFieldsToType(fields: TemplateField[], form: ContractForm, projects: Project[]): TemplateField[] {
  if (form.project === null) return [];
  const project = pickedProject(form, projects);
  return fields.filter(({ code }) => {
    const part = PROJECT_PARTS[code];
    return part !== undefined && !project?.[part];
  });
}

const SECTIONS = [
  { title: 'Subcontractor', has: (code: string) => code.startsWith('selling_company_') },
  { title: 'Work and price', has: (code: string) => ['scope_name', 'scope_description', AMOUNT].includes(code) },
  { title: 'Dates', has: (code: string) => /_date$/.test(code) },
  { title: 'Other details', has: () => true },
];

/** The fields she types, in groups. Project, retainage and number have their own place on the screen. */
export function typedSections(fields: TemplateField[]): { title: string; fields: TemplateField[] }[] {
  const groups = SECTIONS.map(({ title }) => ({ title, fields: [] as TemplateField[] }));
  for (const field of fields) {
    if (isProjectField(field.code) || [RETAINAGE, NUMBER, AMOUNT_IN_WORDS].includes(field.code)) continue;
    groups[SECTIONS.findIndex(({ has }) => has(field.code))]?.fields.push(field);
  }
  return groups.filter((group) => group.fields.length > 0);
}

const HINTS: Record<string, string> = {
  selling_company_name: 'The full legal name, such as Summit Ridge Electric, LLC',
  selling_company_dba: 'The trade name, if it is different from the legal name',
  selling_company_default_signer_title: 'Such as Owner or President',
  scope_name: 'A short title for the work, such as Electrical Work',
  scope_due_date: 'The date this must be signed by, such as 7/13/2026',
};

export function hintFor({ code, type }: TemplateField): string | null {
  if (HINTS[code]) return HINTS[code];
  if (type === 'date') return 'Such as 7/13/2026';
  if (type === 'currency') return 'Such as 250,000. We write it in words for you.';
  return null;
}

// ---------------------------------------------------------------------------
// Retainage
// ---------------------------------------------------------------------------

const countContracts = (count: number) => `${count} ${count === 1 ? 'contract' : 'contracts'}`;
const total = (seen: RetainageSeen[]) => seen.reduce((sum, { contracts }) => sum + contracts, 0);
const isSameName = (a: string | null, b: string | null) =>
  a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

const usedIn = (seen: RetainageSeen[]) =>
  seen.map(({ project, contracts }) => `${countContracts(contracts)} for ${project ?? 'a project without a name'}`).join(' and ');

/** The rates to choose from, each with where it was used. */
export function retainageOptions(seen: RetainageSeen[]): { value: string; usedIn: string }[] {
  return distinctRates(seen).map((value) => ({ value, usedIn: `used in ${usedIn(seen.filter((item) => item.value === value))}` }));
}

const distinctRates = (seen: RetainageSeen[]) => [...new Set(seen.map(({ value }) => value))];

export interface RetainageComparison {
  /** "different" needs a clear warning. "unsure" means that earlier contracts cannot confirm the rate. */
  result: 'same' | 'different' | 'unsure';
  message: string;
}

/** Compares with earlier contracts of the same project, or with all of them when the project is new. */
export function compareRetainage(value: string, project: string | null, seen: RetainageSeen[]): RetainageComparison {
  if (seen.length === 0) {
    return { result: 'unsure', message: 'There is no earlier contract to compare this rate with. Please check that it is what you agreed.' };
  }
  if (project === null) {
    return { result: 'unsure', message: 'We compare this rate with your earlier contracts once the project is filled in.' };
  }
  const sameProject = seen.filter((item) => isSameName(item.project, project));
  const compared = sameProject.length > 0 ? sameProject : seen;
  const matching = compared.filter((item) => item.value === value);
  const others = compared.filter((item) => item.value !== value);
  const otherRates = others.map((item) => `${item.value} in ${usedIn([item])}`).join(', and ');

  if (matching.length === 0) {
    const where = sameProject.length > 0 ? 'your earlier contracts for this project' : 'all your earlier contracts';
    return { result: 'different', message: `This is different from ${where}. They used ${otherRates}. Please check which rate you agreed.` };
  }
  if (others.length > 0) {
    const where = sameProject.length > 0 ? 'Your earlier contracts for this project' : 'This is a new project, and your earlier contracts';
    return {
      result: 'unsure',
      message: `${where} did not all use the same rate. This rate was used in ${usedIn(matching)}. The others used ${otherRates}. Please check which rate you agreed.`,
    };
  }
  if (sameProject.length > 0) {
    return { result: 'same', message: `This is the same rate as in your ${countEarlier(total(matching))} for this project.` };
  }
  return { result: 'same', message: `This is a new project. The rate is the same as in your ${countEarlier(total(matching))} for other projects.` };
}

const countEarlier = (count: number) => (count === 1 ? 'earlier contract' : `${count} earlier contracts`);

// ---------------------------------------------------------------------------
// Check and download
// ---------------------------------------------------------------------------

export interface CheckedValue {
  code: string;
  label: string;
  /** As written in the contract. Null when it is still missing. */
  value: string | null;
  source: string;
}

/** Every detail in the order of the template, with the amount in words after the amount. */
export function checkedValues(template: Template, result: ContractResult, form: ContractForm, projects: Project[]): CheckedValue[] {
  const missing = new Set(result.missing.map(({ code }) => code));
  const written = new Map(result.values.map((item) => [item.code, item]));

  const rows = template.fields.map(({ code, label }) => {
    const value = missing.has(code) ? null : (written.get(code)?.value ?? null);
    return { code, label, value, source: value === null ? 'Still missing' : sourceOf(code, form, projects) };
  });

  const inWords = written.get(AMOUNT_IN_WORDS);
  if (inWords && !missing.has(AMOUNT) && !rows.some(({ code }) => code === AMOUNT_IN_WORDS)) {
    const position = rows.findIndex(({ code }) => code === AMOUNT) + 1;
    rows.splice(position || rows.length, 0, { ...inWords, source: sourceOf(AMOUNT_IN_WORDS, form, projects) });
  }
  return rows;
}

function sourceOf(code: string, form: ContractForm, projects: Project[]): string {
  if (code === AMOUNT_IN_WORDS) return 'Calculated from the amount';
  const project = pickedProject(form, projects);
  const part = PROJECT_PARTS[code];
  if (part && project?.[part]) return 'From the project you picked';
  if (code === RETAINAGE && form.retainage !== 'other') return 'Picked by you';
  if (code === NUMBER && project?.suggestedNumber && form.typed[NUMBER]?.trim() === project.suggestedNumber) {
    return 'Suggested number, picked by you';
  }
  return 'Typed by you';
}

export function wordingMessage({ ready, wording }: ContractResult): string {
  const checked = `${wording.paragraphs} paragraphs checked.`;
  const result = `${checked} Only the blanks you filled in differ from your template.`;
  return ready ? result : `${result} Details that are still missing show in [square brackets].`;
}
