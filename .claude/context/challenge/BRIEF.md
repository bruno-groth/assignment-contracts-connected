# First contract in 10 minutes

A take-home challenge for developers at Contracts Connected.

There is no spec in this brief, on purpose. We want to see how you understand a problem, decide what to build and build it. There is no single right answer.

---

## Contracts Connected in one paragraph

General contractors (the companies that build hospitals, schools and offices) hire dozens of subcontractors on every project: electricians, plumbers, drywall crews. Every one of them signs a subcontract. Contracts Connected is the platform where contractors write, send, negotiate and sign those contracts. Contracts are made from **templates**: a Word document where the parts that change (the subcontractor's name, the contract amount, the start date) are **merge fields** that the platform fills in.

## The person

**Renee Castillo**, Operations Manager at **Northgate Builders, Inc.**, a mid-size general contractor in Tampa, Florida.

- She sends 15 to 30 subcontracts a month.
- For six years, every new subcontract has started as a copy of the last one, edited by hand in Word.
- She is fast in Word and Outlook. She is not technical. She has never heard the words "merge field" or "template variable".
- Her company signed up for Contracts Connected this morning.

## The situation

It is 2 p.m. Renee has to send a subcontract to a new subcontractor today:

> **Bayside Concrete Co.** for the **Lakewood Elementary School Addition** project. Scope: concrete foundations and slab on grade. Contract sum: $638,000. Start: July 13, 2026. Completion: November 20, 2026. Signer: Luis Ferreira, Owner. Address: 5100 Gandy Blvd, Tampa, FL 33611. License: CGC1533310.

She has the folder of Word subcontracts her company has always used. Three of them are in `docs/`. She does not have a template on the platform yet.

**Your challenge:** design and build a working prototype of the experience that takes Renee from her Word files to her first contract, ready to send, in about 10 minutes.

You decide what "ready to send" means, what happens on each screen, where AI helps and where a person decides.

## What we heard from people

We talked to four people. They do not all agree.

> **Renee, Operations Manager:** "I don't have time to learn new software. If it takes longer than copying the last contract in Word, I'll just keep doing that. Honestly, just let me upload the file and fill in the blanks."

> **Marcus Hale, Project Manager at Northgate:** "Last year someone copied an old subcontract and forgot to change the retainage. We paid 10% when the deal was 5%. I want to see exactly what's different from our standard before anything goes out."

> **Priya Nair, Northgate's outside legal counsel:** "Nothing leaves this company unless the legal language is exactly what I approved. I'm fine with software filling in names and numbers. I am not fine with AI rewriting a contract."

> **Contracts Connected Customer Success:** "Customers who don't send their first contract in the first week usually never do. Right now onboarding a customer's templates takes a call with us and a few days of manual work."

## What you get

| | |
|---|---|
| `docs/` | Three real-looking (fictional) Northgate subcontracts, already filled in for three different subcontractors |
| `catalog.json` | The merge fields the platform already knows: code, label, type |
| [SuperDoc](https://docs.superdoc.dev) | An open-source library to open, render, edit and write `.docx` files: browser editor, Node and Python SDKs, CLI and an MCP server. Free to use locally (AGPLv3). |
| Any AI you like | Claude Code, Cursor, Copilot, ChatGPT, an LLM API inside your product. Use it as you would at work. |

The documents are not clean on purpose. Read them.

## Constraints

- **Deadline: 24 hours before your call.** Send your submission at least 24 hours before the call time you booked, so our engineers can review it first. Pick a later call slot if you need more time.
- **Time box: about 6 hours** of work. You cannot build everything. Choosing what not to build is part of the challenge.
- It must run locally with one documented command.
- It must work with the documents in `docs/`, not only with a file you made.
- No login, database or real email sending needed. Fake what is not the point.
- Any stack. We use TypeScript, Vue and Node, but use what makes you fast.
- Use SuperDoc for the Word documents, or tell us why you didn't.

## What to deliver

A Git repository link (or a zip), sent as a reply to the message that sent you this brief, with:

1. **The prototype**, and a `README.md` that says how to run it.
2. **`PRODUCT.md`**, one or two pages:
   - The problem you decided to solve, and for whom
   - The flow, screen by screen (a sketch or screenshots are welcome)
   - What you did **not** build, and why
   - Where you used AI inside the product, and how a person stays in control
   - The risks you see, and how you would know it works (what you would measure)
3. **`ai-history/`** (required): the complete history of every AI chat and coding-agent session you used for this challenge, exported as-is. Claude Code, Cursor, Copilot Chat, ChatGPT, Claude.ai or anything else: include every session from start to finish, unedited. Use each tool's export or share feature (in Claude Code, `/export` in each session, or the session files under `~/.claude/projects/`). Submissions without it are incomplete.
4. **The contract** your prototype produced for Bayside Concrete (a `.docx`).
5. Optional: a recording of 3 minutes or less walking through it.

## What happens next

A 45-minute call with two of our engineers:

- 10 min: you walk us through it as if we were Renee.
- 15 min: we talk about your choices.
- 20 min: we change something together, live, with the AI tools you used.

## What we look at

How you understand the problem, the choices you make and how you explain them, the experience you design, and whether it works. We care much more about your thinking than about how much you built.

## FAQ

**Can I change or add to the catalog?** Yes. Tell us why.

**Can I ask questions?** Yes, reply to the message that sent you this brief. We may answer "your call", and that's a real answer.

**I need an LLM API key.** Use your own. Free tiers and small amounts of credit are enough for this challenge. If you prefer not to use an LLM inside the product, that is a valid choice; explain it in `PRODUCT.md`.

**I ran out of time.** Send what you have and write what you would do next in `PRODUCT.md`. A clear unfinished plan beats a rushed finish.
