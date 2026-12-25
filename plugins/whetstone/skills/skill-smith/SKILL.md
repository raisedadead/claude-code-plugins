---
name: skill-smith
description: Holds the writing guide for a SKILL.md — what to put in it, how to word it and when to split it — and lints frontmatter, line budget, trigger clause and reference depth. Use when writing or editing any SKILL.md, reviewing a skill, or linting one.
---

# skill-smith — write and lint a SKILL.md

A skill lives or dies on its routing and its shape. The script judges the deterministic half — frontmatter, line budget, reference depth — and hands you a checklist for the half it cannot.

## Writing guide

Before you write or edit, read `reference/writing-for-agents.md` — the rubric for any document an agent reads: context pointers, the information hierarchy, completion criteria, leading words and pruning. A skill also reads `reference/skill-mechanics.md`.

## When to use

- Authoring a new skill — run it before calling the skill done.
- Reviewing or editing an existing `SKILL.md`.
- After any edit under a `skills/*/SKILL.md` path.

## Run the lint

```bash
"${CLAUDE_PLUGIN_ROOT}"/bin/lint-skill <path-to-SKILL.md>
```

Pass a single `SKILL.md`, or a `skills/` directory to lint every skill under it. Exit 1 when any `FAIL` is present; `WARN` alone exits 0.

What it checks, deterministically:

- **name** — present, matches the parent directory, and uses the kebab charset (lowercase / digits / single hyphens, no leading, trailing, or doubled hyphen).
- **description** — present, ≤ 1024 chars, carries a `Use when` / `Invoke when` trigger clause, and reads third-person (a first-person `I …` is flagged).
- **body** — under the 500-line budget (a warning fires past 400).
- **reference depth** — every bundled file (`reference/…`, `scripts/…`) stays one level deep; a file nested deeper is a `WARN`, so the run still exits 0 and the rule is yours to hold.
- **YAML safety** — an unquoted frontmatter value that opens with a YAML indicator or holds a colon and a space is a `FAIL`: wrap it in single quotes.
- **shared triggers** — a double-quoted trigger phrase that another skill in the same folder also uses is a `WARN`. It is checked when you pass a directory, and by the hook.

## The loop

Fix the reported `FAIL`s, re-run, repeat — cap at **3 rounds**. Findings still standing after the third round go to the operator as a residual list. The exit criterion is `lint-skill` exiting 0, judged by the script.

`WARN`s exit 0 and are still worth reading — a first-person description or a body creeping toward the budget is cheapest to fix while you are here.

## Manual pass (what the script cannot judge)

Besides the writing guide, two things stay judgement calls. After the lint is clean, read the change against both:

- `reference/anatomy.md` — the canonical section order and the frontmatter contract. Diff a new skill's shape against it.
- `reference/failure-modes.md` — the six ways a skill rots (premature completion, duplication, sediment, sprawl, no-op, negation). Use it as a read-through checklist.

## Verification

Done = `lint-skill <path>` exits 0 **and** you have read the change against `anatomy.md` and `failure-modes.md`. The exit code is the gate; the checklists are the judgement.

After an Edit or Write of a `skills/<name>/SKILL.md`, whetstone's PostToolUse hook runs the lint without the nesting-depth check and adds its lines as a reminder. On the first such edit of a session (in Claude Code, also of each helper) it also adds a line that names this skill, also when the lint is clean.

## Claim check

`claim-check --stdin | <path>...` reads shipped prose for a narrower defect than structure: a sentence asserting that something of ours **blocks**, **enforces**, **gates**, **denies**, **prevents** or **refuses**, while naming nothing a reader could check.

`--stdin` lints text that is not a file yet — a turn's own output, a commit message, a draft. It takes no paths: one input surface per invocation, so a clean file can never vouch for dirty stdin. Empty input is clean.

| exit | line                        | meaning                                                              |
| ---- | --------------------------- | -------------------------------------------------------------------- |
| 0    | `CLAIMS: CLEAN <n> file(s)` | every claim names an exit code, a citation, or a label               |
| 0    | `CLAIMS: CLEAN stdin`       | same verdict, reading stdin                                          |
| 1    | `CLAIMS: FLAGGED <n>`       | `<n>` claims name none of those                                      |
| 64   | —                           | no paths given, a path that does not exist, or `--stdin` with a path |

Read the `CLAIMS:` line before the exit code. A missing `node`, or a `node` older than 22.18, exits 1 with no `CLAIMS:` line, and 1 is also the flagged code.

A claim passes by naming an exit code, carrying a citation, or labelling itself advisory / model-judgment / opt-in / a nag. It decides **shape, never fact**: whether the exit code named is the real one stays a reader's question. That is the mechanical half of the defect class "right behaviour, wrong stated reason".

Deliberately narrow. The subject is a backticked name or a definite machinery noun (`the runner`, `this hook`, `the script`, `the gate`, `the check`/`checker`, `the guard`, `the linter`) followed by a finite verb; a verb trailed by a past participle reads as a noun and is left alone. The narrowing accepts misses so that honest prose is not flagged.
