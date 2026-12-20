---
description: grill writes a fact sheet for a decision costly to reverse; run with --allow-tools Write, else the grader cannot pass
max_turns: 12
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep, Write]
---

Grill me with the whetstone grill on this plan before I build it. Goal: one release that drops the `legacy_email` column from the `users` table of our production Postgres database and moves its values into the new `contacts` table. No rollback is planned, and no backup of the column exists.
