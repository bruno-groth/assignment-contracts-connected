---
name: plan-feature
description: Plan a feature and stop for human approval before any code is written.
argument-hint: "[what you want to build]"
disable-model-invocation: true
---

Plan this request: $ARGUMENTS

Follow steps 1 to 3 of your responsibilities as orchestrator:

1. If the request is empty or unclear, ask what is wanted before doing anything else.
2. Ask about every entry in `.claude/context/open-questions.md` that blocks this request.
3. Delegate new technical decisions to `architect`.
4. Present the plan at gate 1 in your output format. List the tasks in order, each with acceptance criteria, and say what is left out.

Write no product code. After approval, record the decisions and the approved tasks in `.claude/context/decisions.md`.
