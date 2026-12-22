---
name: build
description: Build the rows of a ready dossier plan, one row at a time. Invoke when the user says "ds:build", "build the dossier", "build next", or "--auto".
argument-hint: '[--auto]'
---

# ds:build

Read `loop.md`, which sits beside this skill file (the skill's base directory), and follow it. When your own rules give builds to a worker, the worker does step 5 for its row in the row's worktree, and you do the other steps. Else you do them all. With `--auto`, keep going while `ds handoff` prints `next: /dossier:build`.

Before you end each turn, read `${CLAUDE_PLUGIN_ROOT}/TURN.md`. It says how a dossier turn ends.
