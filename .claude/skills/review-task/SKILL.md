---
name: review-task
description: Run QA and code review on the current changes without changing production code.
argument-hint: "[optional files or focus]"
disable-model-invocation: true
---

Review the current changes. Focus, if given: $ARGUMENTS

1. Find what changed with `git status` and `git diff`. If there is no Git repository and no files were named, ask which files to review.
2. Delegate to `qa-engineer`, then to `code-reviewer` with the QA report.
3. Merge duplicate findings, order them by severity and present them.

Do not fix anything. Ask the human which findings to fix.
