# FORMAT.md: the dossier files

Every shape here is read by a `ds` command. `ds lint` checks the plan file, and `ds triage` checks the tasks and lines.

## Files

```
.scratchpad/
├── OPEN-WORK.md                 the register of open work: one line for each dossier and each loose piece of work
├── LATER.md                     a view of the later lines, written by ds triage
└── dossier/
    ├── <YYYY-MM-DD>-<slug>/
    │   ├── DOSSIER.md           the plan
    │   ├── worklog.md           one line per ds command; notes through ds log
    │   ├── .sessions            one session id per line, of each session that pinned the dossier
    │   ├── missions/O<N>.md     task files, from ds mission
    │   ├── pack-plan.md         from ds pack plan
    │   ├── plan-check-<N>.md    the findings of plan check N, at the path that pack-plan.md names
    │   ├── checked-plan.md      the plan text the plan checker read, from ds record plan
    │   ├── rulings.md           the rulings on the plan check, from ds amend
    │   ├── pack-review.md       from ds pack review
    │   ├── <agent>-<sha>.md     the findings of a review, at the path that pack-review.md names
    │   ├── baseline.txt         from ds check --baseline
    │   ├── check.txt            from ds check
    │   └── samples/<check>/     the other input of a check, read by ds check --baseline
    ├── _programs/<slug>/PROGRAM.md  a program page, from ds program new
    ├── _programs/_archive/<slug>/   closed programs, from ds program close
    └── _archive/                closed dossiers
```

The ledger lives in the main checkout. A `ds` command run in a linked worktree reads and writes the main checkout's `.scratchpad/`. The review record is `$(git rev-parse --git-common-dir)/reviews.jsonl`, which every worktree of the repo shares. The rig's hook writes it when a reviewer ends. `ds` only reads it.

`ds status` and `ds triage` also list a live dossier of another repo's ledger when a session of this machine pinned it, this repo holds its branch (or a lane of it) as a local ref, and its own repo does not. `ds triage` names the `where` of its tasks `<repo>/<slug>`. A pin that cannot be read, or a repo or dossier that is gone, is skipped.

`ds stage [<branch>]` prints one line of JSON for the live dossier whose header names the branch, or whose lane it is. With no argument, the branch is the one of the current work tree. A dossier of this ledger wins. Else it searches every live dossier of each other ledger that a session pin names, pinned or not, and keeps the two other conditions of `ds status`: this repo holds the branch, and the repo of the ledger does not. A ledger that no pin names is not searched. It prints `{"slug","state","held","next","root"}`: `next` is the first `next:` line of `ds handoff`, or an empty string with none, as for a held dossier, and `root` is the main checkout that holds the ledger, the value of `DS_ROOT` for a `ds` command in another repo. When several dossiers match, the pinned one wins, else the last by folder name. With no match, or with no argument on a detached HEAD, it prints `{}` and exits 0. A ledger it cannot read exits 1 with the reason. So does an unreadable file of another pinned ledger, pin file or `sessions` folder when nothing else matches; a file or folder that is gone is no error. It writes nothing and moves no pin (`tests/test_stage.ts`).

## Rows

A row of a plan is a **task**, and a row of `OPEN-WORK.md` is a **line**. The names `## Rows`, `row:`, `rows` and `ds rows` stay, because `ds` and the rig read them. The state `wait` reads as "waiting" in a sentence, and `drop` as "dropped".

```
- O193 next A Remove the review gate at turn end
- O194 wait H Approve the PR
- O195 later H Re-read the spend · until 2026-12-01
- O196 done A Drop the claim check · 3f2a9c1
- O197 drop A Port the pace view · replaced by a new task
```

- The fields are the ID, the state, who (`A` agent, `H` operator), the title, then a tail after ` · `.
- `ds set` moves a `wait H` task or line to `now` or `next` only with `--who A` or `--who H`: the old owner is not kept when a wait ends.
- While a dossier's header says `state: plan`, `ds add --state now` and `ds set <id> now` exit 1 on an agent task of it and write nothing, with `the build is not started: run ds anchors in the worktree of <branch>`. `ds next`, `ds mission` and `ds verify` exit 1 in that state too. An operator task and a line of `OPEN-WORK.md` are not held by this rule (`tests/test_stage.ts`).
- States: `now`, `next`, `wait` (needs the operator, a task or an event first; an `after` tail names the tasks), `later` (comes back on a date or after a named event), `done` (the tail is what changed or was chosen, then the commit; `ds done` on a planned task writes the commit alone), `drop` (the tail is the reason).
- A title is at most 80 characters, with no bold, no code marks, no ` · ` and no other IDs. Detail goes under `## Notes` as `### O<N>`.
- The order of the tasks in a plan is the build order. A task that needs other tasks starts its tail with `after O<N>` (`after O601, O602` for more), naming tasks or lines of the same ledger. A reason can follow after `; `. It is ready when each named one is `done`; a tail that starts `after O` and a digit and misses this form is never ready.
- `ds next` gives the first ready agent task, and does not wait for an operator task above it. `ds handoff`, `ds status`, `ds triage` and `ds rows` show an operator task only when it is ready; `ds triage` lists the others under `Yours, waiting for other tasks`. Put an operator task as late as the first task that needs it allows.
- An agent task in `wait` whose tail names an operator task still works: `ds set <id> next` releases it when that task is done.
- A task of a live dossier that a planned commit names becomes `done` only through `ds verify <id>` and then `ds done <id>`. `ds set <id> done` and `ds done <id> --cite` exit 1 on it and write nothing. A task in no planned commit and a register line close with either form. On the line of a live dossier (its `row:`), `ds set <id> done`, `ds set <id> drop` and `ds done <id> --cite` exit 1 and name `ds close`.
- `ds close "<line>"` writes `done` on the dossier's line. A plan with a task in its Commits table needs a reviewer PASS first: for a branch tip that this repo can see, one in the review record for the tip's tree, or for its patch ID on the same base, or one that a small edit followed; for a tip that is gone or in another repo, a newest `record review` line in the worklog that is PASS (a later CHANGES refuses). It does not read `state`. `ds close --drop "<reason>"` writes `drop` on the line and needs no review. A line that is already `drop` stays.
- `ds handoff` and `ds close` read the review record in the same way. Of the reviewer records that match the tip's tree, or its patch ID on the same base, the newest decides: a CHANGES there asks for a new review. The `whetstone:security-reviewer` records follow the same rule. `ds` does not know which paths are guards: the rig asks for the first security review at landing.
- A PASS matches by patch ID only when `ds` computes the same ID from the reviewed commit, with no user config or gitattributes in it, and the branch changes no submodule commit and no file with a NUL byte. Otherwise a rebase asks for a new review.
- When no reviewer record matches, a PASS still holds after a small edit if all of this is true: it is the newest reviewer record of the branch and names the same base (`origin/main` is read as `main`); the diff from its tree to the tip's tree has 20 lines or fewer, additions and deletions together; that diff has no submodule commit, binary file (also one that a gitattribute marks as text), empty file, changed mode, new symlink or new executable; and the branch has no security-reviewer record, or the newest one that matches the tip is a PASS. If git cannot read the old tree, the PASS does not hold.
- A `now` or `next` line of `OPEN-WORK.md` whose tail starts with `ticked in Reminders` is ticked: `ds triage` and `ds triage --start` list it first, under `Ticked in Reminders, check and close`, and `ds triage --json` gives it in `ticked`. A task of a dossier is not listed there.
- A paused task or line is `wait`, with a tail that starts with `paused`. It keeps its owner. `ds set` and `ds add` refuse a `now`, `next` or `wait` task or line whose tail names `paused` anywhere else, and `ds triage` lists one written by hand under `Out of shape`.
- A `later` tail is one of `until <YYYY-MM-DD>`, `after <dossier-slug>` or `after pr <owner>/<repo>#<n>`. `ds add --state later` and `ds set <id> later` with no tail write `until <tomorrow>`, the UTC date after today, so it comes due the next day; `ds set` on one that is already `later` keeps its tail.
- A check that waits for a trial is a `later` line of the register with `until <the day the trial ends>`, not a task of a dossier or a part of a program. No command enforces this.
- `ds add` gives each task and each line its number from `~/.local/state/ds/next-id`, under a lock, and never at or below the highest O number in the repo's ledger files.

## DOSSIER.md

```
# <slug>

state: plan
row: O<N>
branch: <branch>
base: main
pr: <PR title>
check: yes - <reason>, or no - <reason>
checked: <plan hash, or ->

## Goal
## Scope
## Decisions
## Checks
## Edge cases
## Commits
## Rows
## Notes
```

- **Header**: `row:` is required. It names the ID of the dossier's line in the register, as `O<N>`. When that line is not `now` or `next`, the dossier is held: it keeps its `state`, `ds triage` and `ds rows` give it a `hold` field and no `next` or `needs`, its tasks leave the `wait`, `blocked` and `stale` lists, `ds status` ends with `held: <id> <state>`, `ds handoff` prints one `held:` line with the resume command, and `ds next` exits 3. `ds lint` reports `header: row` when it is missing or has a different shape. `ds` sets `state` (`plan`, `build`, `ship`, `done`) and `checked`; `ds anchors` sets `build`. While `state` is `plan`, and the dossier is not held and its plan is ready, `ds next`, `ds mission` and `ds verify` exit 1 with `the build is not started: run ds anchors in the worktree of <branch>`. `ds close` adds `closed:`. When the ship tool renames the branch from `<type>/cc-<session>-<topic>` to `<type>/<topic>`, the next `ds` command writes the new name to `branch:` and logs it.
- **`check:`**: the author's answer to "does this plan need a plan check?". `yes - <the step>` for a step that cannot be undone, or that picks a vendor or a design; else `no - <why each step can be undone>`. `ds new` writes it empty, and `ds lint` reports a line that has neither form. A plan with no `check:` line is from before this line, and `ds lint` takes it.
- **Goal**: the operator's words, quoted, then one line each for the problem, the reason to do it now and the result that shows it is solved.
- **Scope**: `- in: <text>` and `- out: <text>`. A dossier is one focused change on one branch of one repo, for work that needs more than one session; work that needs more than one dossier is a program (PROGRAM.md below). Once a plan check is recorded, a changed Scope needs a fresh plan check: `ds amend` exits 1 on it. A plan with no plan check has no such hold.
- **Decisions**: `1. <question> — <answer>, because <reason> · <YYYY-MM-DD>`, then `confirmed: "<the operator's words>"`. An answer of `?` is open. A decision split on "discuss more" is answered `split into <n>, <m>`, and its parts are new numbered decisions. A decision that waits on someone outside the room is answered `waits on <who>: <questionnaire path>`, with a `wait` task for it.
- **Checks**: a table `| name | command | expect | guard | rows |`. The command is in backticks, with `\|` for a pipe. `expect` is `exit <n>`. `guard` is `yes` or `no`. `rows` names the tasks the check proves. `ds check --baseline` wants each check to fail, except a guard and a check whose tasks are all `done`, which must pass.
- **Samples**: a folder `samples/<check name>/` holds the files that give a check its other result. `ds check --baseline` runs the check there too, with that folder as the working folder: a check that fails on the tree must exit with its expected code on the sample, and a guard must not. A check with no folder prints `no sample`. A check that reads a live host or an absolute path has no sample.
- **Edge cases**: `- <case> → <task IDs or check names>`.
- **Commits**: a table `| subject | rows | paths |`. Paths are globs (`*`, `**`, or a folder ending in `/`), separated by spaces; `ds lint` reports a comma. A subject is a Conventional Commits subject of at most 50 characters, and no subject is the start of another.
- **Rows**: the tasks.
- **Notes**: free text, one `### O<N>` block per task that needs detail. A `### Map` block holds the dates, one line per stretch of work: `<YYYY-MM-DD> — <what is done by then> (O<N>, O<M>)`. A `### Not in this dossier` block (`### Parked` in an older plan) holds one line for each thing asked for that this dossier does not do: a note, not a task. At close the operator makes it a register line or drops it. No command reads these two blocks.

The plan hash covers Goal, Scope, Decisions, Checks, Edge cases and Commits. A change to those sections after the plan check shows in `ds triage` until `ds amend` passes. A new task needs no new check, with two exceptions: an open operator task during the plan step on a plan that had no plan check, and the task of a review fix that adds a file or a design.

A plan gets one plan check when it says `check: yes` or has an open operator task (an `H` task in `now`, `next`, or a `wait` that is not paused). A plan with no `check:` line gets one when it has two or more commits or such a task. `ds` judges this on each call while `state: plan`, so an operator task added during the plan step turns it on; past the plan step, a plan with no recorded check stays ready from a green baseline of its current text. A plan that needs no plan check is ready once `ds check --baseline` is green for its current text and no plan check is recorded for the dossier. The subtraction pass runs on a plan of 3 or more commits, with or without a plan check, and `ds handoff` asks for its cuts only then. `ds record plan` keeps the checked text in `checked-plan.md`. When that file is absent, `ds` reads the plan in `pack-plan.md` if its hash is the hash of the last `record plan` line. After a `CHANGES` verdict, the author writes a rulings file with one line per block, numbered in the order of the findings file: `block <n>: fixed: <what shows it>` or `block <n>: refused: <what shows it>`. A note needs no line. A finding is a line whose first label is `block:` or `note:`; `ds record plan` prints each one with its number, computes the verdict from the `block:` lines, and exits 2 when the written `VERDICT:` disagrees. `ds amend <rulings file>` exits 1 unless each block has a ruling, the lint is clean, the baseline of the current text is green, and the Goal and Scope equal the checked text. It then sets `checked` and adds the rulings to `rulings.md`. After a `PASS`, `ds amend <notes file>` does the same for a later edit, with a note of what changed. A changed Goal or Scope needs a fresh plan check, and so does a review fix that adds a file or a design; `ds` does not ask for the second one.

## PROGRAM.md

A program is an ordered list of parts. A part is a dossier, an operator step or a check. Only the operator starts a program. A ledger holds any number of programs, each at `.scratchpad/dossier/_programs/<slug>/PROGRAM.md`. No `ds` command reads that folder as a dossier. `ds program new <slug> "<title>"` writes the page and no register line:

```
# Program: <title>

## Goal
## Decisions
## Map

| line | lane | brief |
|---|---|---|

## Notes
```

- **Map**: one line per part; each part is a register line. `line` is its ID, `lane` names the work lane (a check has the lane `check`, which takes the place of its work lane), `brief` is the goal and the result that marks it done, as `<goal>, because <reason>. done when <result>`, not how to build it. An agent line that is not a check finishes only through its dossier. A `|` in a cell is `\|`. The page holds no states: the states live in the register and the dossier files, so the page cannot drift from them.
- `ds program add <slug> "<title>" [--after O1,O2] [--who A|H]` adds a `next` register line, with the tail `after O1, O2` when `--after` is given, and its map line. `ds program add <slug> --line O<N>` maps a line that is in the register, and exits 1 for an agent line that is `done` or `now` with no dossier, unless `--lane check`. Both need `--brief` with a `done when <result>` part (exit 2 without it; a brief already on a map is not checked). `ds set <id> done` and `ds done <id> --cite` exit 1 on an agent line that a map names, that is not a check, and that no DOSSIER.md, live or archived, names in `row:`; a done line from before this rule stays counted as done. `ds program status` prints the `done when` part of each line that is not done or dropped. Both take `--lane` and `--brief`.
- `ds new <slug> --adopt O<N>` starts the dossier of a mapped line: it uses `O<N>` as the `row:` and writes that line as `next A dossier <date>-<slug>`, so the lines that wait on it keep their tails. The line's title becomes the heading of the new `DOSSIER.md`, and `ds program status` prints that heading for the dossier line when it is not the slug. It refuses a line that is not `next` or `wait`, a paused line, a `wait` line whose tail is not an `after` list, an operator (`H`) line, a line that waits on lines not done, and a line that a DOSSIER.md, live or archived, already names. The worklog keeps the old line.
- `ds program status [<slug>]` reads the map, the register and the dossier files, and writes nothing. Its first line is `<slug> · <state> · n of m parts done: a dossiers, b steps of yours, c checks · yours k · next r · waiting w`, where a kind with no done part is left out. Then each map line is in one group, in this order: Done, Dropped, Now (a live dossier whose `row:` is the line and whose line is not paused, with its stage, done/tasks and next task; or a `now` line), Waits on you (a ready line that waits on the operator, by the rule of `ds status`), Next (an agent line that is not a check ends with `start: /dossier:plan, ds new <slug> --adopt <id>`), Waiting (with the ID and title of each line it waits on), Paused, Later, Fix the page (an ID that is not in the register, a cell that is not an ID, or a tail out of the `after` grammar). With no slug, one program prints in full, and several print their first lines only. `--json` prints `{ "programs": [...] }` instead, one entry for each program (or only the named one; an empty list when there is none): `slug`, `state` (`finished` when the map has a line and every line is done or dropped; else `paused` when no line is under Now, ready or waiting on you and at least one line is paused; else `active`; a waiting line does not make a program active), `done` and `total` (map lines, dropped lines left out), `yours`, `ready`, `blocked` (the counts `yours`, `next` and `waiting` of the first line), and `next`, the first ready line as `<id> <title>`, absent when none is ready. With a slug, the entry also has `lines`, one for each map line in map order: `id`, `state`, `who`, `title` (as the text prints it), `tail`, `lane`, `brief`, `group` (the group heading of the text), and `slug` and `name`, the slug and the folder name of the dossier whose `row:` is the line, live or archived, absent with none. `ds show <name> --json` prints that dossier also when another one has its slug. A line that is not in the register has only `id`, `lane`, `brief`, `group`, `slug` and `name` (`tests/test_program.ts`).
- `ds triage --json` also gives `mapped`, the sorted IDs that the maps of the live programs name, or an empty list; the text of `ds triage` and `ds triage --start` does not use it (`tests/test_triage.ts`).
- In `ds triage --json`, each entry of `ticked`, `wait`, `blocked`, `paused` and `due` is `{ id, title, where, why, who }`, with `note`, the text under its `### O<N>` in the `## Notes` of the file that holds the task or line, when it has one; the text of `ds triage` and `ds triage --start` shows neither (`tests/test_triage.ts`).
- `ds program pause <slug> "<reason>"` sets each open map line (`now`, `next`, or a `wait` that is not paused) to `wait`, keeping its owner, with the tail `paused: <reason> (program <slug>; was <state>[ · <tail>])`. A done, dropped or later line, and a line that is already paused, do not change. It checks every line first; one that cannot be written (a title over 80 characters, for example) stops the command with exit 1 and nothing written. `ds program resume <slug>` gives each line with such a tail its state and tail back, with the owner it has then; a paused line written another way stays and is named. The page holds no state. A dossier whose line is paused by a program has `ds handoff` and the refusal of `ds next` name `ds program resume <slug>`, and `ds new --adopt` of such a line names it too.
- `ds program close <slug> "<one line>"` closes a program when each line on its map is `done` or `drop` in the register. It refuses, with exit 1, while a line is in any other state or a map cell is not a register line, and lists each one; it also refuses while a live dossier's `row:` is a line of the map. It writes `closed: <YYYY-MM-DD> <line>` under the title and moves the program folder, with its plan-check and rulings files, to `_programs/_archive/<slug>/`, which `ds program status` does not read. It changes no register line. When that archive folder exists, it exits 1 and moves nothing.

## ds rows

The rig reads `ds rows --json --session <id>`. It prints `{ "dossiers": [...] }`, one entry for each live dossier of the ledger, in the order of `ds triage`, then the session's pinned dossier when it is in another repo. Outside a git repo it prints only that pinned dossier, or an empty list, and exits 0:

- `slug`, and `state`, the stage.
- `rows`: the tasks that are not `drop`. `done`: those in `done`.
- `next`: the first ready agent task, as `<id> <title>`, as `ds triage` gives it; absent when none is ready or the dossier is held.
- `pinned`: the dossier is the one that the `--session` session works on. A session has at most one pin. The plan, build and ship commands move it to their dossier: `new`, `check`, `pack plan`, `record plan`, `amend`, `anchors`, `next`, `mission`, `verify`, `done`, `integrate`, `pack review` and `record review` when they pick a dossier, `shape` and `ci`, also when the command refuses after it picks the dossier. A command that writes to a dossier moves it too: `add` and `log` to their dossier, and `set` to the dossier of the task (`tests/test_ds_rows.ts`). Reads (`handoff`, `turn`, `lint`, `lanes`, `path`, `status`, `rows`, `show`, `ship-args`, `stage`, `program status`), `add --register`, `set` on a line of `OPEN-WORK.md`, `done` with `--cite`, which picks no dossier, and `program close` do not move it. When `ds close` closes the dossier that its session has pinned, it moves the pin to the live dossier of that ledger, not held, that names the session in `.sessions` and has the newest worklog line; with none, it removes the pin (`tests/test_status.ts`). A `close` of another dossier moves no pin. Each pin writes the real path of the dossier folder as the first line of `~/.local/state/ds/sessions/<session id>`, and appends the session id to the dossier's `.sessions` file once. A first line that is not the folder of a live dossier pins nothing. With no `--session`, no dossier is pinned. After a `/clear`, the mod runs `ds pin --from <old session> --session <new session>`, which gives the new session the pin of the old one; an old session with no live pin gives none (`tests/register.test.ts`). A command that names no dossier, on a branch that names none, uses the pinned dossier of `DS_SESSION_ID` or, when unset, `CLAUDE_CODE_SESSION_ID`; with no pin and more than one live dossier, it exits 1 (`tests/test_ds_rows.ts`, `tests/test_portability.ts`).
- `needs`: the IDs of the tasks that wait on the operator, by the rule of `ds status`. A held dossier has none.
- `hold`: `{ id, state, tail, after }` of the dossier's own line, only when the dossier is held. `after` is true when the line waits on lines or tasks that are not done.
- `items`: the tasks that are not `done` or `drop`, in plan order, each `{ id, state, who, title, tail }`, with `note`, the text under its `### O<N>`, when it has one.

- `repo`: only on the pinned dossier when it is in another repo, or when `ds rows` runs outside a repo; it is that dossier's ledger root. A root that is gone or cannot be read, or a dossier that closed, is left out.

`ds rows` writes nothing and pins nothing (`tests/test_ds_rows.ts`).

## ds show

`ds show [<slug>] --json` prints one dossier in full, live or archived, so that a reader parses no dossier file. It writes nothing and moves no pin (`tests/test_ds_show.ts`).

A slug or a full `<date>-<slug>` name picks the dossier, also as `--dossier` or `DS_DOSSIER`. A full name wins over a slug. A slug that dossiers share picks the live one, else the newest. A name that no dossier has exits 1. With no name, it picks the live dossier as other commands do.

A field with no source is an empty string, list or object, or is absent where this list says so.

- `slug`, `name` (the folder name), `path` (the folder) and `archived` (the folder is under `_archive/`).
- `title`: the `# ` heading; absent with none.
- `header`: each header line as a key and a string.
- `goal`, `scope`: the text of the section.
- `decisions`: `{ n, text, date }` for each numbered line; `text` is the whole line without its number and date; no `date` with none.
- `confirmed`: the text after `confirmed:`; absent with none.
- `checks`: `{ name, command, expect, guard, rows, last, baseline }`. `last` is from `check.txt` and `baseline` from `baseline.txt`, each `{ ok, exit, at }`; `ok` is the verdict that the file holds, `at` is the UTC time of the newest run in the worklog, and each is absent with no result. `ds show` runs no check.
- `badChecks`: the lint line of each check row out of shape.
- `edges`: `{ text, refs }`. `commits`: the planned commits, `{ subject, rows, paths }`.
- `rows`: each task of the plan, `done` and `drop` too, `{ id, state, who, title, tail }`, with `note` when it has one.
- `badRows`: `{ line, text, why }` for each fault that `ds lint` reports in the Rows section.
- `reviews`: `{ time, agent, verdict, base, head, findings }`, the records of the header branch in the review record of the repo where the command runs. Empty when the code is in another repo; the worklog keeps the `record review` lines.
- `worklog`: `{ at, text }` for each `- ` line; no `at` on a line with no time.
- `sessions`: the session ids of `.sessions`.

A plan of an older shape prints the fields that it has.

## ds turn

`ds turn` ends each dossier turn (`TURN.md`). It prints the `ds handoff` lines, then one verdict line and the card steps:

- `turn: go` when the handoff has a `next:` line, no `held:` line, and no `operator:` line. A `next: /dossier:build` line gives `turn: go` beside an `operator:` line too: the build goes on, and the operator's step comes on the card at the end. Also `turn: go` when it has a `close:` line, no `next:` line, no `held:` line and no `operator:` line, and the branch is gone or its tip is on `<remote>/<base>`: the session runs `/dossier:close` itself. A pushed branch that has not landed gets `turn: stop`. Else `turn: stop`.
- One `card: <step>` line per Do card step, on go too: each `operator:` line as `[H] <id> <title>` with its reason, a held dossier's resume command, then the step of the `next:` or `close:` line, its text before ` — `.
- At the subtraction cuts the handoff has a `next: /dossier:plan` line, so the verdict is `turn: go`: the session rules on the cuts. A cut that needs the operator goes on a Decide card, which `ds` does not see. A `blocked:` or `ci:` line adds no card step.

`ds turn` writes nothing and pins nothing.

## Verdicts

A findings file from the plan checker or the reviewer ends with one line, `VERDICT: PASS` or `VERDICT: CHANGES`. `ds record plan` and `ds record review` compute the verdict from the first severity label of each finding line: `CHANGES` when a plan-check line is `block:`, or a review line is `blocker:` or `major:`; else `PASS`. A written line that disagrees exits 2 and names both; a file with no `VERDICT:` line exits 1. The reviewers write no count line.
