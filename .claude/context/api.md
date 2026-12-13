# API data for tasks 5 to 7

The exact shapes behind the API table in `plan.md`. The API (task 5) returns them and the screens (tasks 6 and 7) use them. Field codes and labels come from `api/src/catalog/catalog.json`. Types named here without a definition are exported by `api/src/template/setup.ts`.

## Errors

Every error is `{ error: ApiError }` with the HTTP status from `plan.md`.

```ts
interface ApiError {
  code: string;
  message: string;                        // plain text, ready to show to Renee
  file?: string;                          // uploaded file it is about
  fields?: string[];                      // field codes it is about
  sentence?: string;                      // text in the contract, can hold two sentences split by " / "
  fieldMessages?: Record<string, string>; // INVALID_VALUE only: one message per field code
}
```

## Setup

```ts
// POST /api/setups
// With `fields`, no AI is called. Used when she removes a contract and keeps her answers.
request:  { files: { name: string; content: string /* base64 */ }[]; fields?: FieldAnswer[] }
response: { id: string; suggestedBy: 'gemini' | 'openrouter' | null } & SetupReview

// POST /api/setups/:id/check, after every answer. Always send all answers.
request:  { fields: FieldAnswer[]; placeChoices?: PlaceChoice[]; clauseChoices?: ClauseChoice[] }
response: SetupReview

interface SetupReview {
  fields: ReviewedField[];
  sharedPlaces: SharedPlace[];
  clauses: Clause[];
  fixedDates: string[];      // sentences with a date that stays the same in every new contract
  problem: ApiError | null;
}

// POST /api/templates
request:  { setupId: string; name: string; fields: FieldAnswer[]; placeChoices: PlaceChoice[]; clauseChoices: ClauseChoice[] }
response: { id: string; name: string; wording: { paragraphs: number } }
```

- `problem`: the contracts could not be compared with the answers so far (`VALUE_UNCLEAR`, `DIFFERENT_LAYOUT`). The rows are still returned, so she can correct a value or remove a file. Saving is refused while it is there.
- `fixedDates`: filled once every field and shared place has an answer, with the clause texts she picked. The screen shows them before she saves, as a warning that does not block: "These dates will stay the same in every new contract." Empty for the samples (D49).
- Problems in a file itself (`NOT_A_WORD_FILE`, `HAS_TRACKED_CHANGES`, `HAS_CONTENT_CONTROLS`, and a different number of paragraphs) are errors, not `problem`.
- A copied text that is not in the first contract is not an error. Its row has `status: 'not_found'` and a `sourceText`. There is no `NOT_IN_DOCUMENT`.
- `suggestion` offers a longer value, or the same text in the letter case of the body. The second can come with `not_found`, and "keep mine" dismisses it only for scope name and description.
- AI suggestions come back as `sourceText` in the rows. The screen sends them back as answers once she has seen them.
- A first answer can take up to about 55 seconds, because of the AI. The check is fast. Saving takes about 5 seconds.

## Templates and contracts

```ts
// GET /api/templates
response: {
  templates: { id: string; name: string; fields: { code: string; label: string; type: string }[] }[]; // newest first
  projects: (Project & { suggestedNumber: string | null })[];   // next number, such as NB-2026-047-SC-006
  retainageSeen: { value: string; project: string | null; contracts: number }[];
}

// POST /api/contracts. Values as she typed them. null = not entered yet.
request:  { templateId: string; values: Record<string, string | null> }
response: {
  id: string;
  ready: boolean;                              // true when nothing is missing
  missing: { code: string; label: string }[];
  values: { code: string; label: string; value: string }[]; // as written in the contract, with scope_amount_in_words
  wording: { paragraphs: number };             // paragraphs checked and equal to the template
}

// GET /api/contracts/:id/document             the preview, also when not ready
// GET /api/contracts/:id/document?download=1  409 NOT_READY while something is missing
```

- The form shows the fields of the template, so a field she answered "Not in my contracts" is not asked.
- `INVALID_VALUE` covers a value that cannot be understood and a start date that is not before the completion date.
- Downloading a contract updates `data/company.json`: a new project is added, the newest details replace the known ones, and its highest subcontract number is kept. Checking a contract does not change it, so a mistake she corrects before downloading is never offered again. Saving a template only adds projects and details that are still unknown.
- `projects` keeps its order; new ones are added at the end. The form relies on this.
- The download is named `Subcontract <number> - <subcontractor>.docx`.

## Web files

| Files in `web/src/` | Owner |
|---|---|
| `setup/` | Task 6 |
| `App.vue`, `styles.css`, `shared/`, `contract/` | Task 7 |

```ts
// shared/http.ts
export class ApiFailure extends Error { readonly status: number; readonly error: ApiError }
export function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T>; // throws ApiFailure
```

- `shared/DocumentPreview.vue`: prop `source: Blob | string`, a file or the URL of a `.docx`. Read-only.
- `setup/SetupScreen.vue`: emits `created` when a template is saved, and `saved` with the template id when she continues to her first contract.
- Before saving, screen 1 shows the first uploaded contract beside the list, from the browser's own file. After saving, it shows the template.
