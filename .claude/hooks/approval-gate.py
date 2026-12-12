#!/usr/bin/env python3
"""PreToolUse hook: forces a human approval prompt for gated actions.

Gates: git commit/push, dependency changes, and edits to dependency manifests,
the original challenge files, or the guardrails themselves.
It errs on the side of asking: a false positive costs one prompt.
"""
import json
import os
import re
import sys

GIT_GATED = {"commit", "push"}
NODE_MANAGERS = {"npm", "pnpm", "yarn", "bun"}
NODE_GATED = {"add", "remove", "rm", "uninstall", "un", "update", "upgrade", "up", "create", "init"}
NODE_INSTALL = {"install", "i"}  # gated only when a package is named

MANIFESTS = {"package.json","package-lock.json", "pnpm-lock.yaml", "yarn.lock"}
PROTECTED = {
    "/.claude/context/challenge/": "Changes an original challenge file (brief, catalog or contracts).",
    "/.claude/hooks/": "Changes the approval guardrails.",
    "/.claude/settings": "Changes the approval guardrails.",
}


def git_subcommand(args):
    skip = False
    for arg in args:
        if skip:
            skip = False
        elif arg in ("-C", "-c"):
            skip = True
        elif not arg.startswith("-"):
            return arg
    return None


def check_command(command):
    # Quotes and grouping are flattened so `sh -c "npm install x"` is seen too.
    command = re.sub(r"\\\n", " ", command)
    command = re.sub(r"[\"'(){}`$]", " ", command)
    for segment in re.split(r"[;&|\n]+", command):
        tokens = segment.split()
        for i, token in enumerate(tokens):
            name, args = os.path.basename(token), tokens[i + 1:]
            if name == "git" and git_subcommand(args) in GIT_GATED:
                return "Git commit or push: approve the diff and the message first."
            if name in NODE_MANAGERS:
                if NODE_GATED & set(args):
                    return "Changes dependencies."
                for j, arg in enumerate(args):
                    if arg in NODE_INSTALL and any(not a.startswith("-") for a in args[j + 1:]):
                        return "Changes dependencies."
    return None


def check_path(path):
    if os.path.basename(path) in MANIFESTS:
        return "Edits a dependency manifest."
    full = os.path.abspath(path)
    return next((reason for part, reason in PROTECTED.items() if part in full), None)


def main():
    try:
        event = json.load(sys.stdin)
        tool_input = event.get("tool_input") or {}
        if event.get("tool_name") == "Bash":
            reason = check_command(tool_input.get("command") or "")
        else:
            reason = check_path(tool_input.get("file_path") or "")
    except Exception as error:  # never fail open
        reason = f"approval-gate.py could not read this call ({error})."
    if reason:
        print(json.dumps({"hookSpecificOutput": {
            "hookEventName": "PreToolUse",
            "permissionDecision": "ask",
            "permissionDecisionReason": f"Approval gate: {reason}",
        }}))


if __name__ == "__main__":
    main()
