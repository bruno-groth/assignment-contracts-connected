# First contract in 10 minutes

## 1. The problem, and for whom

Renee copies her last subcontract to start a new one. That is fast, but an old value can stay unnoticed. Northgate once paid 10% retainage when the deal was 5%.

We solve this for Renee: **she turns past contracts into a template once, then makes each new contract from that template, never from an old contract.**

**"Ready to send" means** a finished Word file in which:

- every blank is filled in, and someone chose the retainage on purpose;
- all other text matches the saved template, checked by code;
- Renee has seen the values and the document on one screen.

| Wish | What we did | What it costs |
|---|---|---|
| Renee wants speed | One drop, one confirmation, one short form | Setup comes first |
| Marcus wants to see what differs | She must pick the retainage, with a warning if it differs from the uploaded contracts | One more click |
| Priya wants unchanged wording | If fixed text differs from the template, no contract is created | Some valid contracts are refused |

The brief gives no company standard, so "our standard" is the saved template's wording.

## 2. The flow

| 1. Set up your template | 2. New contract | 3. Check and download |
|---|---|---|
| ![Set up your template](docs/screenshots/1-template.png) | ![New contract](docs/screenshots/2-contract.png) | ![Check and download](docs/screenshots/3-check.png) |

1. Renee drops past contracts, once. The app lists each value with its sentence. She corrects mistakes and confirms the list once. If a clause differs between contracts, she picks one.
2. For Bayside she types 11 values and picks three: project, retainage and subcontract number. A known project brings its number, address and owner. A new project is remembered once its contract is downloaded.
3. She sees retainage first, then the wording check, each value's source, and a preview. Download is blocked while a value is missing.

### Two fields we added to the catalog

- **Retainage.** The samples use 10%, 10% and 5%. Without a field, the old rate would stay in every new contract.
- **Effective date.** It differs in every sample. The catalog only had a "must be signed by" date.

### The Bayside contract

[The finished contract](deliverables/Subcontract%20NB-2026-047-SC-006%20-%20Bayside%20Concrete%20Co.docx) has values missing from the brief. **Renee must confirm them before sending it.**

| Value | Our choice | Why |
|---|---|---|
| Retainage | 5% | Same as Palmetto, the project's only sample |
| Subcontract number | NB-2026-047-SC-006 | Next after Palmetto's. It may already be used |
| Effective date | June 22, 2026 | Our assumption |
| Title line | Concrete Work | Our wording |
| Project number, address, owner | Same as Palmetto | Same project |

## 3. What we did not build

- **Sending and signing.** She sends the file from Outlook, as today.
- **Legal approval of the template.** The biggest gap. It needs a process agreed with Priya.
- **Editing a saved template.** If she sees a mistake, she sets up a new one.
- **A subcontractor list.** A first contract does not need it.

## 4. Where AI is used, and how a person stays in control

AI only reads the **first** uploaded contract and suggests which text is which value. It never writes contract text or sees the new contract.

- **Code checks each suggestion.** Text that is not in the contract is dropped.
- **Renee confirms all values** before the template is saved. Code marks values it could not double-check against another contract.
- **Filling and checking use no AI.** Before saving, code checks that the template reproduces each old contract, except clauses where Renee picked another wording.

If Gemini and the OpenRouter fallback fail, Renee copies the values herself, with the same checks.

## 5. Risks and known limits

What can put a wrong value in a contract:

- **A quick click can confirm a wrong value.** With one contract, there is nothing to compare.
- **Old dates.** Before saving, the setup lists dates that stay in the fixed text, if written like `March 9, 2026` or `03/09/2026`. She is warned, not stopped.
- **Old amounts and percentages** written another way, such as `5%` alone beside `five percent (5%)`, can stay without a warning. Names, numbers and addresses in another letter case are caught.
- **Footnotes and comments** are not read, and nothing warns her.
- **Clause choices have no legal review.** Renee's pick goes into every new contract.

Other risks:

- **Privacy.** Free AI tiers may use what we send to improve their products, so real contracts need a paid tier.
- **Licence.** A closed product needs SuperDoc's commercial licence.

## 6. How we would know it works

On the samples, AI suggestions took about 12 to 25 seconds and saving about 5. The final check covered 51 paragraphs. **No person has been timed yet.** We would measure:

- time from upload to first download, against 10 minutes;
- customers who send a contract in their first week;
- suggestions corrected, and setups that stopped;
- errors found after download.

## 7. What we would do next

1. Watch Renee use her own contracts.
2. Get the paid AI tier and SuperDoc licence.
3. Let Priya approve each template.
4. Warn about leftover amounts, percentages, footnotes and comments.
