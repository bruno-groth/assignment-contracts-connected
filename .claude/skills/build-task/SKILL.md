---
name: build-task
description: Build one approved task with the engineer, QA and code review, then stop for human approval.
argument-hint: "[approved task]"
disable-model-invocation: true
---

Build this task: $ARGUMENTS

1. Confirm the task is part of a plan approved in `.claude/context/decisions.md`. If it is not, stop and offer to plan it with `/plan-feature`.
2. Follow steps 4 to 6 of your responsibilities as orchestrator: engineer, QA, code review, fixes, then gate 3.
3. After approval, propose the commit for gate 4.

Build only this task. Do not start the next one.
