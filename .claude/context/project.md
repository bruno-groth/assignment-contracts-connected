# Project context

Verified facts only. Unknowns belong in `open-questions.md`; choices belong in `decisions.md`.

## What we are building

A take-home challenge for Contracts Connected: a working local prototype that takes Renee Castillo from her Word files to her first contract, ready to send, in about 10 minutes. Full brief: `.claude/context/challenge/BRIEF.md`.

**What each person needs**

- **Renee, Operations Manager:** faster than copying the last contract in Word. Not technical, so no terms like "merge field" in the interface.
- **Marcus, Project Manager:** sees exactly what differs from the company standard before sending. An uncorrected retainage once cost them 10% instead of 5%.
- **Priya, legal counsel:** legal language stays exactly as approved. Software may fill in names and numbers; AI may not rewrite a contract.
- **Customer Success:** first contract within the first week, without days of manual template work.

**Limits set by the brief**

- About 6 hours of work. Choosing what not to build is part of the evaluation.
- Runs locally with one documented command.
- Works with the three contracts in `challenge/docs/`.
- No login, database or real email needed.
- Uses SuperDoc for Word documents, or explains why not.

**Deliverables:** prototype, `README.md`, `PRODUCT.md`, `ai-history/` (every AI session, unedited), and the generated Bayside Concrete `.docx`.

## Stack

Monorepo, simple Node API in TypeScript, Vue with TypeScript, Docker containers, Vitest.

**SuperDoc** ([docs](https://docs.superdoc.dev))

- Packages: `superdoc` (browser editor), `@superdoc/vue` (Vue) and `@superdoc/sdk` (Node, works without a browser).
- The editor quickstart asks for Node 22.12 or newer ([quickstart](https://docs.superdoc.dev/editor/quickstart)). The host has Node 20.14.0.
- It supports content controls, which can act as fillable fields. Its document comparison currently fails on a body that contains them ([comparison limits](https://docs.superdoc.dev/document-api/document-comparison)).
- License: `superdoc` and `@superdoc/sdk` are AGPLv3, or commercial. `superdoc` depends on `@superdoc/docx-engine`, which is proprietary: it may be used only through SuperDoc, and not reverse engineered, redistributed or used to build a competing product ([license](https://unpkg.com/@superdoc/docx-engine@0.38.0/DOCX-ENGINE-LICENSE.md)).

**Gemini API** (checked 2026-12-12)

- Free-tier text models include `gemini-4-hydrogen`, `gemini-3.8-flash` and `gemini-3.6-flash` ([pricing](https://ai.google.dev/gemini-api/docs/pricing)).
- Real calls on 2026-12-12 with the Palmetto contract: `gemini-4-hydrogen` returned 503 (high demand) three times out of three. `gemini-3.8-flash` returned all 17 values correctly in 18 s, and ran past the 20 s limit in another call.
- It can return JSON that follows a schema ([structured output](https://ai.google.dev/gemini-api/docs/structured-output)). Node package: `@google/genai`.
- Free-tier limits for these models are shown only in the AI Studio account, not in the docs.
- **Google uses free-tier content to improve its products.** The sample contracts are fictional; real customer contracts would need a paid tier.

**OpenRouter, the fallback** (checked 2026-12-12)

- Free models can be called over HTTP with an API key, at `https://openrouter.ai/api/v1` ([quickstart](https://openrouter.ai/docs/quickstart)).
- Free limits: 20 requests per minute, and 50 per day for accounts with less than 10 credits purchased ([limits](https://openrouter.ai/docs/api-reference/limits)).
- `openrouter/free` picks a free model that supports the requested features ([free router](https://openrouter.ai/docs/guides/routing/routers/free-router.md)).
- JSON schema output is supported by some free models only, and strictness varies by provider, so its output must be validated ([structured outputs](https://openrouter.ai/docs/features/structured-outputs)).
- Whether a free model's provider may train on the content depends on the account's privacy settings ([privacy](https://openrouter.ai/docs/features/privacy-and-logging)).

## The three sample contracts

All are Northgate subcontracts with the same structure and eight articles.

| | Gulfstream | Summit Ridge | Palmetto |
|---|---|---|---|
| Project | Riverside Medical Office Building | Riverside Medical Office Building | Lakewood Elementary School Addition |
| Retainage (4.1) | 10% | 10% | **5%** |
| Subcontract no. | NB-2026-031-SC-022 | NB-2026-031-SC-014 | NB-2026-047-SC-005 |

- Apart from party, project, scope, amount, date and signer details, retainage is the only wording that differs in the extracted text.
- The files contain plain text: no merge fields, content controls, tracked changes or comments.
- One value appears in several places and forms: body, tables, header, footer, uppercase in the signature block, and dates as both `March 9, 2026` and `03/09/2026`.
- A value can share a text run with fixed text, as in the header and footer.

## The contract to produce

Bayside Concrete Co., for the Lakewood Elementary School Addition. Values are in the brief. The Palmetto contract is for the same project, so it shows that project's number, address and owner.

The brief does not give Bayside's retainage, subcontract number or effective date; see D8, D9 and D17 in `decisions.md`. The original `catalog.json` has no code for retainage or effective date; see D10.
