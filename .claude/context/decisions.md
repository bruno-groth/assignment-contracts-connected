# Decisions

Only decisions the human approved. The orchestrator adds an entry after each approval; newest last. To change a decision, add a new entry that replaces the old one.

Format: `ID | Date | Decision | Why | Replaces`

| ID | Date | Decision | Why | Replaces |
|---|---|---|---|---|
| D1 | 2026-12-12 | Monorepo with a simple Laravel 13 API, Vue with TypeScript, and Docker containers | Set by the human | - |
| D2 | 2026-12-12 | Simple architecture and design (KISS) | Set by the human | - |
| D3 | 2026-12-12 | The orchestrator runs as the main session and delegates to the other four agents | The human talks to it directly, and subagents cannot ask the human questions | - |
| D4 | 2026-12-12 | Four approval gates: plan and architecture, scope or dependencies, end of task, commit | Set by the human | - |
| D5 | 2026-12-12 | PHPUnit and Vitest on key flows, with no coverage percentage | Set by the human | - |
| D6 | 2026-12-12 | No PHP or Laravel. The backend is a simple Node API in TypeScript that supports SuperDoc. The monorepo, Vue and Docker stay. Vitest tests both sides, on key flows with no coverage percentage | The project does not need a PHP backend, and SuperDoc has a Node SDK | D1, D5 |
| D7 | 2026-12-12 | "Ready to send" means a finished `.docx` after one short review step, with no separate approval workflow | Set by the human | - |
| D8 | 2026-12-12 | Retainage is a dynamic field. The Bayside contract uses 5% | Interim answer while the Product Owner and stakeholder are consulted | - |
| D9 | 2026-12-12 | Subcontract number and effective date are entered by the user and shown as placeholders until then | Set by the human | - |
| D10 | 2026-12-12 | The product catalog gets two new fields: retainage and effective date | Both vary between contracts and had no field | - |
| D11 | 2026-12-12 | AI only suggests which parts of the Word file are fill-in fields. Filling and comparing are deterministic code | Set by the human | - |
| D12 | 2026-12-12 | AI provider: Gemini API, free models within free limits | Set by the human | - |
| D13 | 2026-12-12 | License: AGPL-3.0 | Matches SuperDoc's open-source license | - |
| D14 | 2026-12-12 | `CLAUDE.md` lives in the root and explains how we work. `README.md` has only description, how to run, technologies and license | Set by the human | - |
| D15 | 2026-12-12 | Fallback AI provider: OpenRouter with free models, used when Gemini fails or reaches its limit | Set by the human; OpenCode's docs limit its free chat models to OpenCode itself | - |
| D16 | 2026-12-12 | The submitted Bayside `.docx` has real values for subcontract number and effective date, not placeholders | Set by the human | - |
| D17 | 2026-12-12 | The submitted Bayside `.docx` uses subcontract number `NB-2026-047-SC-006` and effective date June 22, 2026 | Set by the human; the brief does not give them | - |
| D18 | 2026-12-12 | AGPL-3.0 for our code. The README states that SuperDoc includes a proprietary engine | `@superdoc/docx-engine` has its own license, so D13's reason was incomplete | D13 |
| D19 | 2026-12-12 | "Our standard" in the review step is the contract the user uploads | The brief gives no separate standard | - |
| D20 | 2026-12-12 | Bayside's title line is "Concrete Work" | Confirmed by the human | - |
| D21 | 2026-12-12 | Use several agents in parallel whenever possible | Set by the human | - |
| D22 | 2026-12-12 | Prototype plan approved: flow, structure, packages, catalog fields and tasks in `plan.md` | Approved by the human at gate 1 | - |
| D23 | 2026-12-12 | Safety rules added to `plan.md`: every expected field must be handled before download, retainage only in full form, a mismatch between words and figures blocks download, and values match only as a whole. Common typed formats are accepted | QA and a second design review found ways an old value could stay in the new contract unnoticed | - |
| D24 | 2026-12-12 | OpenRouter rotates through its free models on demand, with no fixed model | Set by the human; free models change often | - |
| D25 | 2026-12-12 | The product creates and saves reusable templates. A new contract comes from a saved template, never from a copy of an older contract | Set by the human; `plan.md` is being revised | Part of D22 |
| D26 | 2026-12-12 | As little friction as possible: few fields to type | Set by the human | - |
| D27 | 2026-12-12 | The human manages `ai-history/`. Agents leave it alone | Set by the human | - |
| D28 | 2026-12-12 | Task 1 approved. SuperDoc fills contracts in place, and its hidden change to the footer's page-number formatting is accepted | The human checked the result in Word | - |
| D29 | 2026-12-12 | "Our standard" is the saved template's wording | The uploaded contracts are deleted after setup | D19 |
| D30 | 2026-12-12 | The next subcontract number is suggested and used with one click, kept as simple as possible | Set by the human | Part of D9 |
| D31 | 2026-12-12 | No paste box, and no AI reading of pasted details | Set by the human; it only read text labelled like the brief's, so it suited just the demo | - |
| D32 | 2026-12-12 | Tasks 3 and 4 run in parallel after tasks 1 and 2 are committed | Set by the human | - |
| D33 | 2026-12-12 | Fields with the same value in all uploaded contracts are marked as not double-checked, and have their own tests | Comparing cannot reveal a missed shared value, as with Gulfstream and Summit Ridge | - |
| D34 | 2026-12-12 | When a clause differs between contracts, both texts are shown and the user picks one | Set by the human; the setup had no way forward | - |
| D35 | 2026-12-12 | Plan revision 2 approved: saved templates, three screens, tasks 2 to 8 | Approved by the human at gate 1 | D22 |
| D36 | 2026-12-12 | Contract amounts are above $0 and below $1 billion, with at most two decimals. Retainage is a whole number from 0% to 100%. Dates are read month first | Confirmed by the human | - |
| D37 | 2026-12-12 | When two fields have the same value in a contract, Renee picks which field each place belongs to | Set by the human; a wrong label would repeat in every new contract | - |
| D38 | 2026-12-12 | If the same text follows the subcontractor name everywhere, the app asks whether the longer text is the full name. The template cannot be saved until it is answered | Set by the human; a leftover such as ", LLC" would put a wrong legal name in every new contract | - |
| D39 | 2026-12-12 | Not in the MVP: a final broad search for leftover values, and refusing files with notes, comments, drawings or symbols. Both are listed as known limits | Set by the human | - |
| D40 | 2026-12-12 | Task 2 approved, with the rare cases in `plan.md` accepted as known limits | Approved by the human at gate 3 | - |
| D41 | 2026-12-12 | The D38 check also covers scope name, scope description, project name, project address and project owner | Approved by the human; a partial value such as "Electrical" would leave " Work" in the template and produce "Concrete Work Work" | - |
| D42 | 2026-12-12 | Task 4 approved. The default Gemini model is `gemini-3.8-flash`, with the 20 s limit kept | Approved by the human at gate 3; `gemini-4-hydrogen` failed in all three real calls, and OpenRouter takes over when Gemini is slow | - |
| D43 | 2026-12-12 | The old document title of an uploaded contract is ignored. The title of the template and of every new contract is still checked | Set by the human; the app always replaces the title, and Renee cannot see an empty or outdated one | - |
| D44 | 2026-12-12 | The setup check and the template request both carry her answers on incomplete values, shared places and clauses | Set by the human; otherwise clauses cannot be shown while a shared place is open | - |
| D45 | 2026-12-12 | Modules in `api/src` are organized in folders: `catalog`, `contract`, `template` and `ai` | Folders requested by the human; the layout follows the existing imports | - |
| D46 | 2026-12-12 | Clause texts with different labels stop the setup. Texts that differ in a number or date show a warning | Approved by the human after the task 3 review; a misread value offered as a clause could otherwise be saved without an error | - |
| D47 | 2026-12-12 | Task 3 approved. Tasks 5 to 8 run in parallel, instead of one after the other | Set by the human at gate 3; commits are still approved separately | - |
| D48 | 2026-12-12 | `api.md` fixes the API data. A comparison problem is returned with the rows instead of as an error, and a text that is not in the contract is a row status | Needed to build tasks 5 to 7 in parallel; otherwise one wrong value would leave Renee without a list to correct | - |
| D49 | 2026-12-13 | Before saving a template, the setup warns about dates left in the fixed text. The warning does not block | Approved by the human: with one contract, a signing date that differs from the effective date stayed in the template without notice; some fixed dates are correct | - |
| D50 | 2026-12-13 | Tasks 5 to 8 approved, with a demo script in `docs/demo.md` | Approved by the human at gates 3 and 4 | - |
