# Approved plan

> **Under revision:** D25 (saved templates) and D26 (few fields to type) change the flow and tasks 2 to 8. Build nothing beyond task 1 until the human approves the revision.

Approved by the human on 2026-12-12 (D22). Safety rules added with approval on the same day (D23). Changes to this plan need a new approval.

## Flow

1. **Start from a contract you already sent.** Drop the Word file. One line says an AI service reads it to find the blanks.
2. **What changes this time?** One row per blank: label, "Last contract said", "New contract". Each row needs one action: type a new value, **Keep the same**, or **Not a blank**.
   - "Found in 4 places" expands to show each place in its sentence, with a tick box.
   - Project rows can be kept together with one button. Subcontractor, amount, dates and number start empty.
   - Retainage must always be typed. Amount in words is calculated and read-only.
   - Northgate's own details are not offered as blanks.
   - Every expected field always has a row. One the AI did not find says "We couldn't find this one": Renee copies the value from her last contract or chooses **Not in this contract**.
   - The amount in words belongs to the contract amount and has no row of its own.
3. **Check and download.** Retainage first, then "Changed", "Kept the same" and the wording check, with a read-only preview.
   - Empty blanks show as `[Subcontract Number]`. Download stays off and lists what is missing.

## Structure

- `api/` (Fastify, TypeScript run directly by Node), `web/` (Vue, Vite), root `package.json` with npm workspaces, `data/` (git-ignored).
- One Dockerfile based on Node 24 Debian slim. Compose services `api` and `web` in dev mode with the source mounted. Command: `docker compose up --build`.
- State per contract in `data/<id>/`: `source.docx`, `blanks.json`, `output.docx`, `review.json`.
- The host's Node is too old, so installs, checks and tests run in the container.

## Finding the blanks

1. Our own reader (`fflate` plus code, independent of SuperDoc) extracts paragraphs from body, tables, header and footer.
2. The API asks Gemini (20 s limit), then rotates through OpenRouter's free models until one gives a usable answer (10 s each, three at most), with plain `fetch`, for `{code, value}` pairs with a JSON schema.
3. Code drops any pair with an unknown or duplicate code, a value that is not exact text in the document, or a date, amount or percentage that does not parse.
4. Code finds every place and form: exact, uppercase, `05/11/2026`, amount in words. The longest value wins, so `NB-2026-047-SC-005` is never split by `NB-2026-047`.
5. Signer titles match only as the full text after `Title:`, because `President` is also inside `Vice President of Operations`.

If both providers fail or no key is set, the same rows appear empty. Renee copies each value from her last contract, and it is checked at once.

Request and response details for both providers: `.claude/context/ai-providers.md`.

**Matching rules (D23)**

- Match whole values only: `NB-2026-047` never matches inside `NB-2026-047-SC-005`, even when the longer value is unknown.
- Retainage matches only in its full form, `five percent (5%)`. A source value of `5%` alone is refused.
- If the source amount in words does not match its figures, or is written differently from our format, show a clear warning and block download until Renee resolves it. The same applies to a retainage such as `five percent (10%)`.
- Matching is case-sensitive, apart from the deliberate uppercase form. Do not count a value twice when it equals its own uppercase form.

**Typed values (D23)**

- Accept common forms such as `638000`, `$638,000`, `7/13/2026`, `5` and `5%`, ignoring spaces around them, and write them in the contract's format. Refuse anything unclear with a message.
- Parse amounts from text, not floating-point numbers. Dates are month first and must not shift with the time zone.

## Filling

- `@superdoc/sdk` in the API, replacing text in place with no content controls. Work from the last place to the first.
- For each place: `doc.query.match` (case-sensitive, explicit story), then `doc.replace` with `changeMode: 'direct'`. Headers and footers come from `doc.headerFooters.parts.list`.
- The document title property also holds the subcontract number. Update it automatically with `doc.documentProperties.update`; it is not shown as a place.
- Formats: `July 13, 2026`, `07/13/2026`, `$638,000.00`, `Six Hundred Thirty-Eight Thousand and 00/100 Dollars`, `five percent (5%)`. Retainage accepts whole numbers only.
- Fallback if task 1 shows SuperDoc cannot do this safely: edit the Word XML directly and keep SuperDoc for the preview. This needs the human's approval first.

## Proof

- Apply the confirmed replacements to the source text, then read the output file. Every paragraph must match exactly, in order and number. Any difference returns an error and deletes the output. Automatic page numbers are ignored.
- List the old and new value of every blank, and search for old values still present anywhere, including the title property.
- The standard we compare against is the uploaded contract (D19).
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

## API

Errors are `{ error: { code, message, fields? } }`. An unknown id returns 404.

| Method and path | Request | Success | Errors |
|---|---|---|---|
| `POST /api/contracts?name=` | Raw `.docx` body, 10 MB limit | 201 `{ id, suggestedBy: "gemini" \| "openrouter" \| null, blanks: [{ code, label, type, sourceText, places }] }` | 400 `NOT_A_WORD_FILE`, 413, 422 `HAS_TRACKED_CHANGES`, 422 `HAS_CONTENT_CONTROLS` |
| `POST /api/contracts/:id/places` | `{ code, sourceText }` | 200 `{ places: [{ id, part, before, text, after }] }` | 422 `NOT_IN_DOCUMENT` |
| `POST /api/contracts/:id/generate` | `{ blanks: [{ code, sourceText, placeIds, value }] }`; `value: null` means placeholder | 200 `{ ready, missing, changed, kept, leftovers, wording: { paragraphs, differences } }` | 422 `INVALID_VALUE`, 422 `INVALID_PLACE`, 500 `WORDING_CHANGED`, 500 `FILL_FAILED` |
| `GET /api/contracts/:id/document` | `?download=1` to download | 200 `.docx` | 409 `NOT_READY` when downloading with blanks missing |

## Catalog

`api/src/catalog.json` is a copy of the original plus:

- `scope_retainage_percentage`, "Retainage", type `percentage` (new type)
- `scope_effective_date`, "Effective Date", type `date`

## Approved packages

`@superdoc/sdk`, `superdoc`, `fastify`, `fflate`, `vue`. Development: `vite`, `@vitejs/plugin-vue`, `vitest`, `typescript` (6.0.x), `vue-tsc`, `@types/node`.

## Tasks

| # | Task | Done when | Estimate | Status |
|---|---|---|---|---|
| 1 | Project setup and SuperDoc test | One command starts both services. A script fills Palmetto's header number, footer name, uppercase name and retainage, with all other text and run formatting unchanged. The browser viewer shows the result. Stop and report | 45 min | Done |
| 2 | Reader, place finder, value formats, catalog | The reader returns the 51 text paragraphs of each sample. The finder returns exactly the 30 places QA listed for each, without `Vice President` in Summit Ridge. Amount words match all three samples. The matching and typed-value rules hold | 45 min | To do |
| 3 | Fill and proof | All three samples fill with Bayside values: no wording differences, no old values left, title updated. A test that alters one legal word is rejected | 40 min | To do |
| 4 | AI suggestions and fallback | With mocked responses: an invented value is dropped, a Gemini failure calls OpenRouter, an OpenRouter failure or unusable answer moves to the next free model, and all failing returns `null`. One real call per provider works | 35 min | To do |
| 5 | API routes | Each success and error case above has a test | 25 min | To do |
| 6 | Screens 1 and 2 | A row cannot be skipped, including fields the AI did not find. Retainage is never pre-filled. The flow works with no AI key | 45 min | To do |
| 7 | Screen 3 | Retainage is first. Download is off while blanks are missing. Preview matches the file | 25 min | To do |
| 8 | Deliverables | Bayside `.docx` checked in Word, README, `PRODUCT.md`, `ai-history/` | 20 min | To do |

If time runs short, cut styling in task 7 first, never the proof.

**Left out (explain in `PRODUCT.md`):** saved templates, Northgate details as blanks, comparing several contracts, editing inside the document, clause library, sending, decimal retainage, tracked-change output.
