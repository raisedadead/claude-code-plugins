---
name: program
description: Plan a program, a dossier of dossiers, and track it in layers. Invoke when the user says "ds:program", "plan a program", "dossier of dossiers", or when a goal needs more than one dossier, for large or complex work in one repo, work across repos, or a sequence of operator steps between dossiers.
argument-hint: <slug> [goal sentence]
---

# ds:program

A program is the umbrella for a large change, like an epic: it outlines the dossiers that the change goes through, and each dossier is one scoped piece with its own tasks. On disk, it is one page, `.scratchpad/dossier/_programs/<slug>/PROGRAM.md`, and a set of register lines. The page holds the goal, the decisions that bind every dossier, and the map: one row per line, with its lane and brief. The states live only in the register and the dossier files. `${CLAUDE_PLUGIN_ROOT}/FORMAT.md` (PROGRAM.md) has the exact shape. Do not write a state on the page.

## Discovery

- Quote the operator's goal. Read the open work: `ds triage` and the register.
- Split the goal into dossiers and operator steps. A dossier is work of more than one commit. An operator step is a line `--who H`, such as a go, a login or a review by a person outside the room.
- Each dossier is one focused change on one branch of one repo. A program holds work that is large or complex for one dossier, in one repo or across repos.
- A dossier that changes another repo stays in this ledger. It lands from a worktree of that repo, with `DS_ROOT` set to the main checkout of this repo, where `.scratchpad/` lives.
- When a later dossier needs an earlier one installed (a plugin, a tool release, an applied config), map an operator line between them, such as "refresh and reload the plugins", with `--who H --after <the earlier line>`, and give the later line `--after` that operator line.

## Steps

1. `ds program new <slug> "<title>"` prints the page path. Write the Goal.
2. Put each line on the map, in build order. A map line is a dossier (an agent line that you start with `ds new <slug> --adopt O<N>`), an operator step (`--who H`), or a check (an agent line with `--lane check`, which you close by hand). An agent line that is not a check finishes only through its dossier: `ds set <id> done` and `ds done <id> --cite` exit 1 on it. The brief is the goal and the result that marks it done, not how to build it: `--brief "<goal>. done when <result that can be measured>"`. `ds program add` exits 2 without a `done when <result>` part. The how goes in the dossier.
   - a new line: `ds program add <slug> "<title>" --after O1,O2 --lane <L> --brief "<goal>. done when <result>"`, with `--who H` for an operator step;
   - a line that is already in the register: `ds program add <slug> --line O<N> --lane <L> --brief "<goal>. done when <result>"`; it exits 1 for an agent line that is `done` or `now` with no dossier, unless the lane is `check`.
   The `--after` lines make the layers: a line starts only when each line it names is done. Lines that touch the same paths get the same lane, so that no two sessions change the same files at the same time.
   A check that waits for a trial, such as a week of use, is not a map line. When the trial starts, add it to the register: `ds add "<title>" --register --state later --tail "until <YYYY-MM-DD>"`, with the day the trial ends. The program closes without it.
3. Decisions that bind every dossier go under `## Decisions`, numbered, as in a plan. Ask them on Decide cards, at most 3 questions per card, and only for the layer that starts next. Wait for the answer before the next card. A decision for a later layer waits until that layer is next.
4. One plan check of the page, only when the program has a line that cannot be undone, picks a vendor or a design, or is the operator's (`--who H`): in one message, spawn one `whetstone:plan-checker` agent with the page path and the goal. Rule on each block in `rulings-<n>.md` beside the page, as `/dossier:plan` step 5 says.
5. Start each dossier whose line is ready with `/dossier:plan`. Its step 1 runs `ds new <slug> --adopt O<N> --branch <branch>` for the mapped line, so the line keeps its ID and the lines that wait on it keep their tails.
6. Plan a later layer only when its lines are ready. Do not plan the dossiers of a layer that still waits.
   To stop a whole program for a while, run `ds program pause <slug> "<reason>"`: each open line becomes `wait` with a tail that holds the reason, its old state and its old tail, and the dossiers of those lines are held. `ds program resume <slug>` gives each line back its state and tail. The page itself holds no state.
7. When `ds program status <slug>` shows every line done or dropped, close the program with `ds program close <slug> "<what it delivered>"`. It moves the page to `_programs/_archive/`.

End each program turn with `ds program status <slug>`. Tell the operator what it shows in plain words: what is done, what runs, what waits on them, what is ready and what is blocked. Fix each line under "Fix the page" before the turn ends. A turn that started a dossier then ends as `${CLAUDE_PLUGIN_ROOT}/TURN.md` says.
