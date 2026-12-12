# Project guide

These rules apply to every agent and every session in this repository.

@.claude/context/project.md

## Never guess

- Do not invent requirements, business rules, contract values, API behaviour or library features.
- If something is unknown, look for it in this order: the code, `.claude/context/`, official documentation.
- If it is still unknown, ask. The orchestrator asks the human. Every other agent stops and returns `NEEDS_INPUT` with its questions.
- Label anything unverified as unverified. Never present it as fact.

## Product rules

- AI only suggests which parts of a Word file are fill-in fields. A person confirms every suggestion.
- Filling and comparing contracts is deterministic code, with no AI.
- Legal text never changes. Only confirmed field values may differ from the source.

## Agents

A session started with `claude` in the repository root runs as the orchestrator.

| Agent | Job | Changes files |
|---|---|---|
| `orchestrator` | Coordinates, asks the human, combines results | Shared context, commits |
| `architect` | Proposes technical decisions | No |
| `engineer` | Writes production code | Production code, `README.md` |
| `qa-engineer` | Tests key flows and edge cases | Tests |
| `code-reviewer` | Finds bugs and quality problems | No |

| Command | What it does |
|---|---|
| `/plan-feature <request>` | Plans the work and waits for approval |
| `/build-task <task>` | Builds, tests and reviews one approved task |
| `/review-task` | Runs QA and code review on the current changes |

## Human approval gates

Work stops at each gate until the human explicitly approves. Approval covers only what was shown, not the next step.

| Gate | What the human approves |
|---|---|
| 1. Plan and architecture | Task breakdown and technical decisions, before any code |
| 2. Scope or dependencies | Any new package, catalog change, or work outside the approved plan |
| 3. End of task | The result, with QA and code review findings, before the next task |
| 4. Commit | The diff summary and the commit message |

`.claude/settings.json` and `.claude/hooks/approval-gate.py` (needs Python 3) prompt for commits, pushes, package changes and edits to protected files. Never work around a prompt, for example by rewording a command. A denied prompt means no.

## Keep it simple

- Choose the simplest solution that meets the approved task. Build nothing for a hypothetical future need.
- Add an abstraction only when a second real use exists.
- Use what Node, Vue and the browser already provide before adding a package.

## Testing

- Vitest for both the API and the frontend.
- Cover key flows and their edge cases. There is no coverage percentage target.

## Shared context

| File | Content | Who writes it |
|---|---|---|
| `.claude/context/project.md` | Verified facts (loaded above) | Orchestrator |
| `.claude/context/decisions.md` | Decisions the human approved | Orchestrator |
| `.claude/context/plan.md` | Approved design and task status | Orchestrator |
| `.claude/context/open-questions.md` | What is still unknown | Orchestrator |
| `.claude/context/challenge/` | Original brief, catalog and contracts | Nobody; read-only input |

`README.md` is for people who run the project: description, how to run, technologies and license. Anything about how we work belongs in this file.

All project files, code and comments are written in English.
