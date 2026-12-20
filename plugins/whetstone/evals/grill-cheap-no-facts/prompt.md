---
description: grill writes no fact sheet for a cheap decision; run with --allow-tools Write, else the grader cannot fail
max_turns: 12
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep, Write]
---

Grill me with the whetstone grill on this change before I make it. Goal: the log line `job done` in `scripts/worker.sh` reads `job finished` instead. Nothing parses that line.
