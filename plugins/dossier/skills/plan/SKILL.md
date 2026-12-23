---
name: plan
description: Open a dossier and write its plan with the operator, then get it checked by a fresh agent before any build when a step cannot be undone, picks a vendor or a design, or is the operator's. Invoke when the user says "ds:plan", "start a dossier", "plan this", "grill me" in a repo with `.scratchpad/dossier/`, or when work needs more than one commit.
argument-hint: <slug> [goal sentence]
---

# ds:plan

You are the Chief of Staff. You ask the questions and write the plan text. The `ds` commands do every step that gives the same result each time. Do not copy lines, count, rename or move rows by hand.

## Discovery

Discovery is the long part of the work, and it comes before the plan text. A surprise that the plan check or a review finds later is a gap in this step.

- A dossier is one focused change on one branch of one repo. Work too large or complex for one dossier, in one repo or across repos, is a program: plan it with `/dossier:program`. A dossier that changes another repo stays in this ledger and is built from a worktree of that repo with `DS_ROOT` set to the main checkout of this repo, where `.scratchpad/` lives.

- Read each file the plan changes, and each file or command that consumes it.
- Each fact in the plan carries its probe: the command and its result, or a `path:line`. A fact with no probe stays out of the plan.
- Run each command the plan hands out, a check or a step of a row, before it goes in: with `--help`, as a dry run, or on a sample.
- The row list is the build order. Put each row after the rows it needs, and name them in its tail as `after O<N>`: `ds next` hands out only a ready agent row (FORMAT.md, Rows). Put each operator row as late as the first row that needs it allows.
- A check that waits for a trial, such as a week of use, is not a row. When the trial starts, add it to the register: `ds add "<title>" --register --state later --tail "until <YYYY-MM-DD>"`, with the day the trial ends. The dossier closes without it.

## Steps

1. `ds new <slug> --branch <branch>` prints the plan file. When a program page (`/dossier:program`) maps the line of this dossier, run `ds new <slug> --adopt O<N> --branch <branch>`, so the line keeps its ID. The branch is the name the kernel's worktree rule gives this session and topic; the build makes its worktree under that name. Fill the file in this order. `${CLAUDE_PLUGIN_ROOT}/FORMAT.md` has the exact shape.
   - **Goal**: the operator's words, quoted.
   - **Scope**: one `- in:` line and one `- out:` line. Once a plan check is recorded, a changed Scope needs a fresh plan check: `ds amend` exits 1 on it. Each thing asked for that this dossier does not do goes under `### Parked` in `## Notes`, one line each: a note, not a row.
   - **Decisions**: grill the operator with the `whetstone:grill` method: the goal first, then one section at a time, each a Decide card in the grill format. Ask only what the session cannot settle, and ask a settled decision again only when an answer changes its premise. Look up each fact yourself; send a `whetstone:gatherer` agent only for a search across 5 or more files or for web research, the web research on Sonnet where the host takes a model. Write one numbered line per decision, `<question> — <answer> · <date>`.
     - "Discuss more" on a decision: answer it `split into <n>, <m>` and ask the parts as new numbered decisions.
     - A decision only someone outside the room can answer: write the `whetstone:grill` questionnaire to `questionnaire-<n>.md` in the dossier folder (`ds path`), answer the decision `waits on <who>: <questionnaire path>`, and add a row for it with `ds add "<title>" --who H --state wait`.
     - Then add `confirmed: "<the operator's words>"`.
   - **Rows**: add each with `ds add "<title>"`, never by hand, before any section names it. Put row detail under `## Notes` as `### O<N>`.
   - **Checks**: each check is a command that fails today and passes when the work is done. A guard check passes today and must stay green. For a check that reads files of the tree, write its sample: the files as the finished work leaves them, under `samples/<check name>/` in the dossier folder (`ds path`). For a guard, the sample holds the fault it must catch. `ds check --baseline` runs each check on its sample.
   - **Edge cases**: `- <case> → <row or check>`.
   - **Commits**: the planned commits, with subject, rows and paths. Plan few commits, and keep each one whole.
   - **`check:`**, in the header: `yes - <the step>` when a step cannot be undone or picks a vendor or a design, else `no - <why each step can be undone>`. The number of commits does not matter.
2. Run `ds lint` until it prints `LINT: OK`.
3. Run `ds check --baseline` until it prints `BASELINE: OK`. A plan with `check: no` and no open operator row needs no plan check. With fewer than 3 commits, `ds handoff` then names `/dossier:build`, and steps 4 to 6 do not run. With 3 or more, run step 4 with the subtraction pass and no plan checker, skip step 5, and do step 6.
4. Run `ds pack plan`. In one message, spawn one `whetstone:plan-checker` agent with the pack path, and, on a plan of 3 or more commits, the subtraction pass: `whetstone:whetstone-doubter` with the subtraction mission of `whetstone:doubt-pass`, the pack as the artifact, Goal and Scope as the contract, and no `model`. Run the subtraction pass once per plan: on the first check, or, while `state: plan`, when an amend first takes the plan to 3 commits. The pack names the findings file. The plan checker writes it, and it ends `VERDICT: PASS` or `VERDICT: CHANGES`.
5. Run `ds record plan <findings>`. It computes the verdict from the `block:` lines.
   - Exit 0: the plan check passed.
   - Exit 2 with `the findings file says VERDICT:`: the checker's `VERDICT:` line disagrees with its finding lines. Resume the same checker once with SendMessage to correct that line, then record again. A second mismatch goes to the operator. Any other exit 2 is a usage error: fix the command.
   - Exit 1: the checker asked for changes. The checker's job is to doubt. Your job is to rule on each block, not to take it on its word. Write one line per block in a rulings file in the dossier folder:
     - `block <n>: fixed: <the change, and the run or path:line that shows it works>`, or `block <n>: refused: <the run or path:line that shows the plan is right>`. Run the proof first.
     - A note needs no ruling line. Fix it only when the build would go wrong without it.
     - Then run `ds lint`, `ds check --baseline` and `ds amend <rulings file>`. `ds amend` exits 1 until each block has a ruling, the lint is clean and the baseline of this text is green.
   - A plan that needs a plan check gets one. Offer or recommend no other, except for a review fix that adds a file or a design (`/dossier:ship` step 3); the operator can order one. A changed Goal or Scope is a new plan: `ds amend` exits 1 on it, and steps 4 and 5 run again.
6. The subtraction pass, on a plan of 3 or more commits: rule on each cut yourself. Take a cut that leaves the Goal and Scope whole, or keep the piece when the plan needs it. Only a cut that removes something the operator asked for goes to the operator: put it on the same Decide card as any plan-check finding that needs them, one numbered question per cut, with your pick as (a), and end the turn on that card. After the rulings, `ds log "subtract: <its first line>; took <cut numbers or none>"`; without Whetstone, `ds log "subtract: skipped, no Whetstone"`. Until that line is in the worklog, `ds handoff` asks for the cuts. A taken cut changes the plan: run `ds lint` and `ds check --baseline`, and, on a plan that had a plan check, `ds amend <notes file>`, where the notes file names the cuts taken.

Before you end each turn, read `${CLAUDE_PLUGIN_ROOT}/TURN.md`. It says how a dossier turn ends. Each grill turn ends on its Decide card, and so does a turn with a cut that needs the operator: `ds turn` cannot see that card and still prints `turn: go`.
