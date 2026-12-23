---
name: build
description: Build the tasks of a ready dossier plan, one after the other, until the work is done or needs the operator. Invoke when the user says "ds:build", "build the dossier" or "build next".
---

# ds:build

Read `loop.md`, which sits beside this skill file (the skill's base directory), and follow it. When your own rules give builds to a worker, the worker does step 5 for its task in the task's worktree, and you do the other steps. Else you do them all.

Go on from one task to the next. A summary that announces the next step is no reason to stop: take the step. Anthropic's guide says to "name the stops you do want, for example when no work can advance without the user's input" ([Prompting Claude Opus 5.5](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/prompting-claude-opus-5-5#unattended-agentic-runs)). Here, `ds turn` names them: `turn: stop`.

Before you end each turn, read `${CLAUDE_PLUGIN_ROOT}/TURN.md`. It says how a dossier turn ends.
