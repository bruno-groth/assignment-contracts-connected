# Plan

Revision 2, with saved templates. Approved by the human on 2026-12-12 (D35). Changes to this plan need a new approval.

## Flow

The app opens on screen 2 once a template exists. Interface text is plain: never "merge field" or "template variable".

1. **Set up your template** (first time only)
   - Drop one or more past contracts. One line says an AI service reads the first one. With a single contract, say that nothing can be cross-checked and suggest adding another.
   - Every expected field has a row with its label, old value and sentence. One button confirms them all: **These are right, save my template**.
   - A field that was not found says "We couldn't find this one": copy the value, or choose **Not in my contracts**.
   - A field with the same value in every uploaded contract says "We couldn't double-check this one", because comparing cannot confirm it.
   - Trade name, tax ID and signing deadline share one line, "Not found in your contracts", when none of them is present.
   - When the same text follows the subcontractor name in every place, the name is probably incomplete. Ask "Is the full name Summit Ridge Electric, LLC?" She confirms it or keeps her version (D38).
   - When two fields have the same value, such as start date and effective date, or both signers have the same title, the app does not guess. It shows each place in its sentence and she picks the field it belongs to (D37).
   - When fixed wording differs between contracts, show the texts side by side and let her pick one. Nothing is preselected. Show these choices only after every field row is handled, so a missed value is not mistaken for a clause.
   - The template is shown beside the list.
2. **New contract:** one short form.
   - Typed (11): subcontractor name, address, license, signer name, signer title, title line, scope description, amount, start, completion, effective date.
   - Clicked (3): a known project (fills name, number, address and owner; "Another project" opens the four fields), retainage, subcontract number.
   - Retainage shows the rates seen and "Other", with nothing preselected. The number is offered as one click, "Use NB-2026-047-SC-006", with a note that it only knows the contracts it has seen.
   - Calculated: amount in words. Fixed in the template: Northgate's details.
3. **Check and download:** retainage first, then every value with its source, the wording check and a read-only preview. Download stays off and lists what is missing.

## Structure

- `api/` (Fastify, TypeScript run directly by Node), `web/` (Vue, Vite), root `package.json` with npm workspaces, `data/` (git-ignored).
- One Dockerfile based on Node 24 Debian slim. Compose services `api` and `web` in dev mode with the source mounted. Command: `docker compose up --build`.
- The host's Node is too old, so installs, checks and tests run in the container.

**Storage**

- `data/templates/<id>/`: `template.docx` and `template.json` (name, fields, clause choices, fingerprint).
- `data/company.json`: projects, highest subcontract number per project, retainage rates seen. No subcontractor details.
- `data/contracts/<id>/`: `output.docx` and `contract.json`.
- `data/setups/<id>/`: the uploaded contracts. Deleted when the template is saved. Abandoned setups are deleted when the API starts.

## Template

A template is a normal Word file in which each value is replaced by its label, such as `[Subcontractor Name]`. It holds no value from an old contract. New contracts are filled only from a saved template.

## Finding the values

1. Our own reader (`fflate` plus code, independent of SuperDoc) extracts paragraphs from body, tables, header and footer.
2. The API asks Gemini (20 s limit), then rotates through OpenRouter's free models (10 s each, three at most), for `{code, value}` pairs from the **first contract only**. Details: `ai-providers.md`.
3. Code drops any pair with an unknown code, conflicting duplicates, a value that is not exact text in the document, or a date, amount or percentage that does not parse.
4. Code finds every place and form: exact, uppercase, `05/11/2026`, amount in words. The longest value wins.
5. Signer titles match only as the full text after `Title:`, because `President` is also inside `Vice President of Operations`.
6. With several contracts, code lines up their paragraphs, reads the same fields from the others and lists every paragraph whose fixed wording differs.

If the AI fails or no key is set, the same rows appear empty and each copied value is checked at once.

**Matching rules (D23)**

- Match whole values only: `NB-2026-047` never matches inside `NB-2026-047-SC-005`, even when the longer value is unknown.
- Retainage matches only in its full form, `five percent (5%)`. A source value of `5%` alone is refused.
- If the source amount in words does not match its figures, or is written differently from our format, stop the setup with a clear message and ask for another file or a correction in Word. The same applies to a retainage such as `five percent (10%)`.
- Matching is case-sensitive, apart from the deliberate uppercase form. Do not count a value twice when it equals its own uppercase form.

**Incomplete values (D38, D41)**

- Compare the text right after the name in every place it appears, ignoring case. If they all continue with the same text, such as `.` or `, LLC`, suggest the longer name. The correct full name never triggers this, because the signature block ends right after it.
- This applies to values found by AI and to values copied by hand.
- The same check covers the scope name, scope description, project name, project address and project owner. For example, `Electrical` is always followed by ` Work`, so the app asks whether `Electrical Work` is the full value.

**Clause choices (D34, D46)**

- A choice is offered only when its texts carry the same labels. Otherwise the app probably misread a value, so setup stops and shows the sentence. This can also stop a valid pair of contracts.
- When the texts differ in a number or date, she can still choose, but first sees that it looks like a value that changes per contract.
- A value of another contract counts only when it can be read in exactly one way and all its places agree. Otherwise setup stops with `VALUE_UNCLEAR`, naming the file, the field and the sentence.
- When wording differs, the three optional fields need an explicit answer before clauses are shown.
- The same labels in every text also mean that no field can disappear from the template.

**Typed values (D23)**

- Accept common forms such as `638000`, `$638,000`, `7/13/2026`, `5` and `5%`, ignoring spaces around them, and write them in the contract's format. Refuse anything unclear with a message.
- Amounts are above $0 and below $1 billion, with at most two decimals. Retainage is a whole number from 0 to 100 (D36).
- Parse amounts from text, not floating-point numbers. Dates are month first and must not shift with the time zone.

## Filling

- `@superdoc/sdk` in the API, replacing text in place with no content controls. Work from the last place to the first.
- For each place: `doc.query.match` (case-sensitive, explicit story), then `doc.replace` with `changeMode: 'direct'`. Headers and footers come from `doc.headerFooters.parts.list`.
- The document title property also holds the subcontract number. Update it automatically with `doc.documentProperties.update`; it is not shown as a place.
- Formats: `July 13, 2026`, `07/13/2026`, `$638,000.00`, `Six Hundred Thirty-Eight Thousand and 00/100 Dollars`, `five percent (5%)`. Retainage accepts whole numbers only.
- Fallback if task 1 shows SuperDoc cannot do this safely: edit the Word XML directly and keep SuperDoc for the preview. This needs the human's approval first.

## Proof

| Stage | What must match | If not |
|---|---|---|
| Past contracts to template | The template, filled with each contract's own values, equals that contract paragraph by paragraph. The old title of an uploaded contract is ignored, because the app replaces it (D43); the title of the new template must be exactly `Subcontract [Subcontract Number]`. A difference is accepted only in a clause where Renee picked another text | No template is saved |
| Template is clean | No value from any uploaded contract is left in it, including the title | No template is saved |
| Template unchanged | Its SHA-256 fingerprint is checked before each use | Refused |
| Template to contract | The template text with the entered values equals the output exactly, in order and number | Output deleted |
| Ready to download | No bracketed label is left | Download stays off |

- "Our standard" is the saved template's wording (D29).
- Start must be before completion.
- Automatic page numbers are ignored.
- Refuse files that contain tracked changes or content controls, with a plain message.

**Lessons from task 1, for tasks 3 to 5**

- The proof must fail when a replacement is missing. Test it with the untouched source as the output: it must report every place and the title. Never skip a part because it equals the source.
- SuperDoc adds `w14:paraId` to paragraphs, splits the footer's page-number runs and adds `w:szCs` to them. None of this changes text.
- Text with spaces at its edges needs `xml:space="preserve"`, or Word may join words. Check this in the output.
- `doc.replace` returns its result under `.receipt`. Passing `evaluatedRevision` from `query.match` as `expectedRevision` fails with `REVISION_MISMATCH`.
- Use a temporary `stateDir` and close the document and client in `finally`, or contract copies stay on disk.
- A killed process leaves contract copies in the `stateDir`, so the API must delete old ones when it starts.
- Splitting the page-number runs makes the numbers smaller in LibreOffice (about 11 pt to 8 pt; the file asks for 8 pt).
- When the experiment is deleted, stop giving the `web` container access to `data/` and the challenge folder. Otherwise the dev server can serve an unfinished contract and bypass `NOT_READY`.

## API folders (D45)

| Folder in `api/src/` | Modules | Job |
|---|---|---|
| (root) | `server.ts`, `app.ts` | Start the API |
| `catalog/` | `catalog.ts`, `catalog.json` | The fields a contract can have |
| `contract/` | `reader.ts`, `finder.ts`, `formats.ts`, `errors.ts` | Read a contract and find values in it |
| `template/` | `setup.ts`, `comparison.ts`, `filler.ts`, `proof.ts` | Create, fill and prove |
| `ai/` | `suggestions.ts` | Suggest field values |

Each test sits next to its module. Task 5 adds its routes and storage in folders of their own. No index files that only re-export.

## API

The exact data is in `api.md`, which wins over this table where they differ (D48). An unknown id returns 404.

| Method and path | Request | Success | Errors |
|---|---|---|---|
| `POST /api/setups` | `{ files: [{ name, content }] }`, base64, 15 MB in total | 201 `{ id, suggestedBy, fields, sharedPlaces, clauses }` | 400 `NOT_A_WORD_FILE`, 413, 422 `HAS_TRACKED_CHANGES`, `HAS_CONTENT_CONTROLS`, `AMOUNT_MISMATCH`, `RETAINAGE_MISMATCH`, `DIFFERENT_LAYOUT`, `VALUE_UNCLEAR` |
| `POST /api/setups/:id/check` | `{ fields: [{ code, sourceText, keepAsIs? }], placeChoices?, clauseChoices? }` (D44) | 200 `{ fields, sharedPlaces, clauses }` | A value that cannot be read comes back as `problem`, with the rows |
| `POST /api/templates` | `{ setupId, name, fields, placeChoices, clauseChoices }`, with the same fields as above (D44) | 201 `{ id, name, wording }` | 422 `FIELDS_MISSING`, `NAME_NOT_CONFIRMED`, `PLACE_NOT_CHOSEN`, `CLAUSE_NOT_CHOSEN`, `VALUE_UNCLEAR`; 500 `WORDING_CHANGED`, `FILL_FAILED` |
| `GET /api/templates` | - | 200 `{ templates, projects, retainageSeen }` | - |
| `GET /api/templates/:id/document` | - | 200 `.docx` | - |
| `POST /api/contracts` | `{ templateId, values }`; `null` means not entered yet | 201 `{ id, ready, missing, values, wording }` | 422 `INVALID_VALUE`; 409 `TEMPLATE_CHANGED`; 500 `WORDING_CHANGED`, `FILL_FAILED` |
| `GET /api/contracts/:id/document` | `?download=1` to download | 200 `.docx` | 409 `NOT_READY` |

- `sharedPlaces` lists each place that more than one field claims, with its sentence and the possible fields.
- `clauses` lists each differing paragraph with its texts and the contracts that use them.
- `DIFFERENT_LAYOUT`: a contract whose paragraphs cannot be lined up with the first one. The message names the file and asks her to remove it.

## Catalog

`api/src/catalog/catalog.json` is a copy of the original plus:

- `scope_retainage_percentage`, "Retainage", type `percentage` (new type)
- `scope_effective_date`, "Effective Date", type `date`

## Approved packages

`@superdoc/sdk`, `superdoc`, `fastify`, `fflate`, `vue`. Development: `vite`, `@vitejs/plugin-vue`, `vitest`, `typescript` (6.0.x), `vue-tsc`, `@types/node`.

## Tasks

| # | Task | Done when | Estimate | Status |
|---|---|---|---|---|
| 1 | Project setup and SuperDoc test | One command starts both services. SuperDoc fills the Palmetto contract in place | 45 min | Done |
| 2 | Reader, finder, value formats, catalog | The reader returns the 51 text paragraphs of each sample. The finder returns exactly the 30 places QA listed for each, without `Vice President` in Summit Ridge. Amount words match all three samples. The matching and typed-value rules hold | 45 min | Done |
| 3 | Template creation, comparison and proof | See below | 75 min | Done |
| 4 | AI suggestions and fallback | With mocked responses: an invented value is dropped, a Gemini failure calls OpenRouter, an OpenRouter failure or unusable answer moves to the next free model, and all failing returns `null`. One real call per provider works | 35 min | Done |
| 5 | Contract from template, and all routes | Bayside fills with no differences. Missing values show as labels and block download. An edited template is refused. Every error above has a test | 40 min | Approved |
| 6 | Screen 1 | Three samples need one drop and one confirmation. Missing fields, an incomplete name, shared places and differing clauses cannot be skipped. Works with no AI key | 60 min | Approved |
| 7 | Screens 2 and 3 | Bayside needs 11 typed values and 3 clicks. Retainage is never preselected. A second contract skips the setup | 35 min | Approved |
| 8 | Deliverables | Bayside `.docx` checked in Word, README, `PRODUCT.md` | 20 min | Approved. The check in Word is still open |

The estimates above are build effort and turned out too high: task 1 took about 13 minutes to build and task 2 about 6, each estimated at 45. Reviewed on 2026-12-12 at 14:00: 2 h 25 min used since the start, and about 2 h 15 min left including QA, review and approvals.

Task 2 is approved and committed before tasks 3 and 4 start in parallel, on separate files.

**Task 3 is done when**

- Each sample works as the first contract, and all three give the same template text.
- No old value is left in the template.
- An untouched contract given as the output fails the proof.
- **Shared values:** with only Gulfstream and Summit Ridge uploaded, leaving out each of the five values they share (project name, number, address, owner and retainage) blocks saving every time, although comparing shows no difference. Each of the five is marked as not double-checked.
- **Differing clause:** with one fixed clause changed in one contract, both texts are returned, saving is blocked until one is picked, the picked text is in the template, and any other difference still fails.
- **Incomplete name:** `Palmetto Drywall & Framing Co` and `Summit Ridge Electric` each suggest the full name, and saving is blocked until it is confirmed. The three full names suggest nothing.
- **Same value in two fields:** with start date equal to effective date, and with both signers having the same title, saving is blocked until each shared place has a field. The finished template has the right label in each place.
- The experiment files are deleted, and `web` no longer sees `data/` or the challenge folder.

If time runs short, cut in this order: styling, the number suggestion, saving new projects. Never the proof.

**Left out (explain in `PRODUCT.md`):** pasting details to fill the form, editing a saved template, a subcontractor list, Northgate details as blanks, legal sign-off on the template, leaving one contract out of the comparison, sending, decimal retainage.

**Known limits (explain in `PRODUCT.md`, D39):**

- An old value written in a second form is not found or reported, such as `5%` alone, `5/11/2026` or `$412,750` without cents. Comparing contracts reveals some of these. Renee must check the template preview.
- Addresses written in capitals are not found.
- Wrong amounts in words are missed in two rare layouts: extra text between the bracket and the words, as in `$412,750.00 (the sum of …)`, and `(US)` between the words and `Dollars`.
- The setup stops for a valid contract if the paragraph with the contract amount also has another amount in words only, such as `Five Hundred Dollars per day`, or if another amount in figures comes right after the amount in words. The message should show that sentence.
- The contract amount in another wording beside figures without cents, such as `four hundred twelve thousand seven hundred fifty dollars ($412,750)`, is not reported.
- A wrongly copied value that is also common legal wording, such as only `Work` as the scope name, can replace that wording with a label. The list of places and the template preview show it.
- Setup stops for valid contracts when a value is unclear: a signature date that differs from the effective date, retainage with steps such as "ten percent (10%), reduced to five percent (5%)", or both address paragraphs reworded. She can continue without that contract.
- The retainage comparison counts uploaded contracts only, not contracts made in the app. If a project is renamed, its earlier rates are no longer linked to it.
- A reload of the page clears an unfinished form. An API restart removes a setup that is not saved yet.
- Swapping only the numbers of two articles is offered as a clause choice, with the warning.
- Two contracts whose clauses mention different fields stop the setup, even when both are right (D46).
- Non-breaking spaces or hyphens, double spaces and curly versus straight apostrophes count as different text, so a value written that way is not found.
- Footnotes, endnotes, comments, drawings and special symbols are not read, and text in newer text boxes is read twice. Such files are not refused.
