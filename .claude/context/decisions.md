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
