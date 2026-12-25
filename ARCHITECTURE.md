# ARCHITECTURE.md

Living document. Read it before changing anything under `plugins/`. Update it when a decision changes — not on a schedule, and not to record activity.

Companion: [`RESEARCH.md`](./RESEARCH.md) holds decisions with their rejected alternatives, facts with a shelf life, and open strides. This file holds what we believe now; that one holds why, and what is still owed. Neither is a history — see its "Collapse, don't stack" rule.

## The tenet

**"Get the job done right the first time, so less effort is spent in verification."** (the operator, 2026-11-12)

Every rule below serves that sentence. A change that adds a round of checking, a question or a gate has to show the job it gets right the first time; one that only moves effort into verification goes the wrong way.

## What this solves

An agent will happily report success it cannot demonstrate. These two plugins exist to make "done" a checkable fact rather than a claim: a piece of work is tracked in one resumable plan file, and every gate along the way ends in an exit code, a computed number, or a verdict line that is honestly labelled as a judgment.

Built by one operator for their own projects. The operator's conventions are the defaults — that is what makes these plugins opinionated rather than generic. whetstone works without the operator's rig. dossier is built for that rig: it names the rig's parts and does not fall back when one is missing (D26, `plugins/dossier/ADAPTERS.md`). A capability that helps in a consuming project is in scope; a file left behind in that project is not. Behave everywhere; leave nothing behind.

## The pair

`dossier` runs a piece of work from one plan file. `whetstone` is the craft — grill and doubt before code, diagnose during, lint after authoring, anti-slop on changed TypeScript lines — plus the research and HTML reports that carry evidence to a human reader (D49, D50).

They are designed to be installed together and used together, and neither manifest declares the other as a dependency. `whetstone` works alone, and that is a hard invariant, not a nicety: it stays independently publishable. `dossier` names whetstone's agents for the plan check, the review and the lookups, and has no other route to them (D26).

Composition depth, not fusion. Merging them has been proposed and rejected twice.

## Host boundaries

**Share the operation, not the host API.** A host adapter translates native events, supplies the plugin root and working directory, and returns context in the host’s format. Dossier’s startup operation takes a process runner. Whetstone’s lint reminder takes file reads, directory listings and a session key. Neither operation imports a host SDK.

The rig owns permissions, independent review records and landing policy. A port must account for those separately from loading skills or running scripts. [The illustrated host guide](./PORTABILITY.md) traces the two hooks, pin transfer, review and close. [ADAPTERS.md](./plugins/dossier/ADAPTERS.md) lists the rig dependencies.

**Translate lifecycle intent, not event names.** An in-place context reset keeps the session pin. Only an explicit clear that replaces the session carries a pin to the new ID. A fork or an ordinary new session is not a clear. Native reminders are session context or tool output, never permission decisions. [Host differences](./PORTABILITY.md#what-changes-across-hosts)

**Share the mission, not the caller's transcript.** Whetstone’s role files own prompts and tool grants. The native adapters narrow those grants to available host tools and a named evidence file. The workflow owns batching and ruling order. A missing child or missing quote leaves a claim `UNRULED`; a quoted verdict remains model-judgment. [Dispatch and evidence](./PORTABILITY.md#who-runs-a-specialist)

## Ledger model

One piece of work is one plan file: `.scratchpad/dossier/<date>-<slug>/DOSSIER.md`. The register of all work is `.scratchpad/OPEN-WORK.md`. It has one line for each dossier and each loose row. Every row has one shape and one ID, `O<N>`, from one counter shared across repos. The shapes are in [`plugins/dossier/FORMAT.md`](./plugins/dossier/FORMAT.md).

**A step that gives the same result each time it runs is a `ds` command.** A model does only the judgement: the questions, the plan text, the code, the review and the conflicts. The cycle is plan, one plan check when the plan says `check: yes` (a step that cannot be undone, or that picks a vendor or a design) or has an open operator task, anchors, one task after the other, one review of the branch, shape, the landing, close. The commands exit 1 and do nothing when the step before them has not passed: `ds anchors`, `ds next` and `ds mission` need a plan that is ready for its current text (checked, or a plan that needs no plan check and has a green baseline), `ds next`, `ds mission` and `ds verify` exit 1 while the header says `state: plan`, until `ds anchors` sets `state: build`, and in that state `ds add --state now` and `ds set <id> now` exit 1 on an agent task, `ds done` needs a passing `ds verify`, and for a row in a planned commit `ds set <id> done` and `ds done --cite` exit 1, so verify is its only way to `done`; `ds set` and `ds done --cite` also exit 1 on the line of a live dossier, which only `ds close` and `ds close --drop` write; `ds shape` exits 1 when the files would change.

**The checker doubts, and the author rules.** A plan check is paid to find faults, so a finding is a claim with its proof, not an order. On `CHANGES` the author rules on each block with a run or a `path:line`: it is fixed or refused. A note needs no ruling. `ds amend` exits 1 until each block has a ruling, the lint is clean, the baseline of the new text is green, and the Goal and Scope are the checked ones; then it marks the plan checked, with no second model round. The branch review reads the findings and the rulings. A changed Goal or Scope is a new plan and gets a fresh check.

**The review is tied to the tree. History travels; authority does not.** The rig's hook writes the verdict with the tree hash and the patch ID in `$(git rev-parse --git-common-dir)/reviews.jsonl` when a reviewer ends. `ds handoff` and a plain `ds close` only read it, to learn whether the branch tip has a PASS: by tree, by patch ID, or from a reviewed tree that at most 20 changed lines separate from the tip (FORMAT.md, Rows, has the conditions); `ds close` exits 1 without one, and for a tip it cannot see it reads the newest `record review` line of the worklog, which must be PASS instead. `ds pack review` does not read it: the diff is always from the merge base to the head, and the reviewer computes it again from the repo, the branch and the head SHA. Shaping rewrites the commits but not the files, so the review still holds after it. The rig separately checks its own session memory when a landing requires review; it does not import trust from that file, so a new session runs its own review. [Review and landing](./PORTABILITY.md#why-can-a-passing-review-still-need-review)

**The plugin names the whetstone helpers and ships no agents.** The main session builds, or hands the code of a row to a worker when the agent's own rules say so. The `whetstone:plan-checker`, `whetstone:reviewer` and `whetstone:gatherer` agents ship in whetstone with their tools. The operator's rig holds them to a read-only shell and scratch-only writes, and writes the review record (`plugins/dossier/ADAPTERS.md`).

## Priorities

**Honesty > Recoverability > Leverage. In that order.**

A stated ordering settles arguments before they start.

- **Honesty** — never claim enforcement we do not have. A gate that is opt-in, default-off, or advisory is not a gate; say so. A verdict parsed from a model is model-judgment, not computation; label it.
- **Recoverability** — the ledger must survive a crash, a compaction, and a lost session. Steps that buy resumability are paid for without argument.
- **Leverage** — operator output per unit of ceremony. Fewer verbs, less typing, no new operator surface without a fight.

This ordering is descriptive, not aspirational. It does not say how hard a gate may push, which is what the next rule is for.

## Enforcement strength matches evidence strength

**Block what you can prove. Nag what you suspect. Log what you merely observed.**

Orthogonal to the ordering above — no priority ranking explains why one hook hard-denies and another never blocks. Signal quality does.

| gate                          | signal                                                                                                              | action                                                                                                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| whetstone html-report         | a Mermaid diagram its parser rejects, or a missing or broken browser                                                | `bin/html-report` exit 1 or 69; no new page is written                                                                                                                                                                           |
| whetstone html-report labels  | a working label, such as `T13`, `§T` or `fCC:1:2`, in the report's prose                                            | stderr line per label after the page is written, exit 0, never blocks                                                                                                                                                            |
| whetstone anti-slop           | an anti-slop finding on a line the change adds, or no oxlint result                                                  | `bin/anti-slop` exit 1 on a finding, 69 when the install or oxlint fails; it changes no project file, and the fixes are model-judgment                                                                                          |
| whetstone verify-claims       | a claim whose grounder returned no verdict with a quote                                                             | `UNRULED` in the tally, never blocks                                                                                                                                                                                             |
| whetstone skill lint reminder | an Edit or Write of `skills/<name>/SKILL.md` that `lintSkill` flags (without the nesting-depth check), or a quoted phrase in the first sentence of its Use-when clause that another SKILL.md in the same `skills/` folder also has; and the first such Edit or Write of a session or a helper, lint clean or not | PostToolUse context, never blocks; each write reports the file's current findings, and that first one also points to the `skill-smith` writing guide |

A gate that blocks on a signal it cannot back will be disabled by the operator within a week, and then it enforces nothing at all. Overreach and absence look identical in the logs.

No hook in either plugin makes the model continue at turn end. The claim check is a command, `bin/claim-check`, and no hook runs it (D73).

## Enforcement must travel with the plugin

A consumer installs what is under `plugins/`: `hooks/` and `skills/`, dossier's `cli/`, and whetstone's `agents/` and `bin/`. They never receive `.github/`. Any rule enforced only in this repo's CI is a benefit no consuming project ever gets, and measuring its value from inside this repo will overstate it — the safety net here is not present there. When a check could live in either place, prefer the plugin: a `ds` command or a `bin/` script when it must stop a step, a hook when a reminder is enough.

**The rule is about reach, not content.** A gate encoding a fact about correctness belongs in the plugin, where it travels. A gate encoding one operator's preference belongs in that operator's harness, however well it would travel — shipping a taste to everyone who installs the plugin is the failure this rule invites when read too far. The split test is whether the threshold is a fact or a preference: an unbacked-claim lint is the first, a reply-length ceiling the second. D18 holds the worked example, where one wave built both and sent them to different homes.

Skill and agent bodies reach bundled files through `${CLAUDE_PLUGIN_ROOT}`, braced: Claude Code substitutes that form when it loads the text, and the Bash tool's environment carries no plugin variable, so the bare `$CLAUDE_PLUGIN_ROOT` reads as empty (F38). A repo-relative `plugins/dossier/` or `plugins/whetstone/` path fails the same way, since neither exists at the install path.

`${CLAUDE_PLUGIN_DATA}` follows the same rule, so a skill passes it to its script on the command line: `html-report` keeps its renderer there, and falls back to `${XDG_CACHE_HOME:-~/.cache}/whetstone/html-report` when the variable is empty (D49).

A plugin's `bin/` is documented as reaching the Bash tool's `PATH`. Whether it also reaches a hook, an MCP server or an LSP server is not stated either way, so a hook that calls a plugin executable resolves the full path itself rather than relying on a bare name. The cost is asymmetric: a full path works whether or not the `PATH` would have carried it. F31 carries the scope, the inference and the wave that read it too far.

## Verdict grammar

Every gate ends in one of these signals. The enforcement column is the honesty tenet made concrete — it separates what is computed from what is merely parsed. This table lives here and nowhere else.

| surface             | signal                                                                                        | enforced by                                                                  |
| ------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `whetstone-doubter` | `DOUBT: FAILURES` or `NO FAILURE FOUND`                                                       | model-judgment, parsed                                                       |
| `ds record plan`, `ds record review` | `VERDICT: PASS` or `VERDICT: CHANGES` in the findings file; exit 0 on PASS, 1 on CHANGES, 2 when the line disagrees with the finding severities | the severity labels are model-judgment; code computes the verdict from them. Neither command validates the reviewer's reply, creates a rig record or authorizes landing. |
| `ds amend` | `PLAN: amended <hash>`; exit 1 on a block with no ruling, a lint problem, a baseline that is not green, or a changed Goal or Scope | code — `cli/ds`; each ruling is model-judgment, and the branch review reads it |
| `ds lint`, `ds check`, `ds verify`, `ds shape` | `LINT: OK`, `CHECK: OK`, `BASELINE: OK`, `VERIFY <id>: PASS`, `SHAPE: OK`; exit 1 otherwise | code — `cli/ds` |
| subtraction pass    | `SUBTRACT: NOTHING TO CUT` or `SUBTRACT: <n> CUTS`                                            | model-judgment, parsed; it runs on the doubter's own `opus` |
| `skill-smith` lint  | `FAIL` / `WARN` lines; exit 1 if any `FAIL`                                                   | code — `lint-skill`                                                          |
| flake route         | per-test rate; anything between 0 and 1 is flaky                                              | code — `flake-runner`                                                        |
| `tiger-style` check | `TIGER: CLEAN <n> file(s)[, <m> skipped]`, `BLOCK <n>` or `NAG <n>`; exit 0/1/2               | code — `tiger-check`                                                         |
| `html-report`       | exit 0 written, 1 a diagram did not parse, 64 usage, 69 no browser or install failed          | code — `bin/html-report`                                                     |
| `anti-slop`         | `SLOP: CLEAN` exit 0, `SLOP: FOUND` exit 1, 64 usage or no base, 69 install or oxlint failed   | code — `bin/anti-slop`; the fixes are model-judgment                         |
| `verify-claims`     | per claim `CONFIRMED`, `UNSUPPORTED`, `CONTRADICTED`, `SOURCE-DEAD` or `UNRULED`              | model-judgment for the verdict; code for `UNRULED` (no verdict with a quote) |

## Tenets

1. **Deterministic over discretionary.** Where a number exists, use the number. A flake is a computed rate, a verified row is an exit code.
1. **Honest enforcement labels.** Every rule is tagged `code` or `model-judgment`. Parsed is not computed. The verdict grammar above is the ledger of these labels.
1. **First principles, subtract first.** Before a change adds anything, ask what it is for, what breaks without it, and what can go. Take the first rung that holds: delete > simplify > optimise > automate. "It may be done" is an allowed answer: when no rung is owed, stop. New code runs a finer ladder — skip it, reuse an existing pattern, stdlib, the native platform, an installed dependency, a one-liner, then minimal new code with one test when it has logic. The verb budget is the first instance: the default answer to a new operator verb is no. Enforcement: model-judgment, parsed — the whetstone `doubt-pass` subtraction pass returns a `SUBTRACT:` line in `/dossier:plan` on a plan of 3 or more commits, and the lead takes each cut that leaves the Goal and Scope whole and logs it. The operator rules only on a cut that removes something they asked for.
1. **Wire, don't merge.** Composition routes, never fusion. whetstone runs with no sibling; dossier names the whetstone agent at each step that needs one.
1. **Assert the negative space.** Prove a gate fails when it should, not only that it passes when it should. A test that was never red proves nothing. Enforcement: model-judgment; no code checks that a test failed first (D89).
1. **Bound every loop.** A plan that needs a plan check gets one, and each review fix that adds a file or a design gets one. Doubt-pass caps at three cycles. `/dossier:build` builds tasks until `ds next` exits 3 (no agent task is ready: the tasks left wait on the operator or on other tasks) or 4 (no task is left). A dossier turn then starts the next step only on `turn: go` from `ds turn` (no ready task waits on the operator, though the build step starts beside one, and the dossier is not held), and only while no `ds` exit 3 stands, the last `ds` command did not fail and no Decide card is open (`plugins/dossier/TURN.md`). `ds ci` runs again once for a run that has not ended, then the turn ends. A task that fails `ds verify` twice in the same way gets a new diagnosis, and becomes `wait` when that fails too. Any new loop states its bound.
1. **Zero technical debt.** A caught bug becomes an enforced invariant, not a comment promising a fix — `ds:backprop` is the mechanism. Denying debt markers at write time is a coding standard, so it lives in the operator's harness rather than here; a plugin should not ship one person's style opinion to everyone who installs it.
1. **A built-in is the first rung.** Claude Code ships `/review`, `/security-review` and `/simplify`. Use or gate a built-in first. The suite rebuilds one only when a probe or the operator shows that it falls short, and a §D row records the reason (D72). Enforcement: model-judgment; no check compares a new file with the built-ins.
1. **Recommend from probes.** A recommendation cites the file:line or command that backs it, for every file it moves, renames or depends on. When a premise changes, re-derive every decision that rested on it. Audit a decision set against its own constraints before the operator confirms it. No recommendation comes before the goal is known. Enforcement: model-judgment — the `whetstone:grill` format puts the backing beside each recommendation, and no code reads it.

## Testing standard

Tests here guard hard-won invariants. They do not assert that prose says what prose says.

- **Every gate needs both a positive and a negative test.** One proving it fires, one proving it does not false-positive. TIGER_STYLE's golden rule of assertions — assert the positive space you expect, and the negative space you do not — applied to hooks.
- **Prefer one algorithm to two that agree on fixtures.** Where a predicate must exist twice, make the second a transcription of the first, not an independent implementation that happens to match. A shared fixture set only proves agreement on the cases someone thought of: one pairing predicate, since removed, passed four such fixtures while still diverging on a fifth, because one side decided by set membership at the end and the other by deleting as it walked. Aligning the algorithms closed the whole class; adding fixtures would only have closed the case that was found.
- **Cross-check load-bearing predicates in two places.** Where two subsystems must agree on what a value means, test the agreement from both sides on a shared fixture. A parity claim that runs against one implementation is not a cross-check, and a failure message naming a property the test never verifies hands the next reader a false belief about coverage.
- **A false positive becomes a permanent regression test.** Each gate has a test that it fires and a test that it does not fire on the case that once fooled it.
- **A test drives the unit it names, at the cheapest layer that proves it.** The pre-push hook test once ran the linters, the type checker and the test suite nine times to prove that the hook stops a push: 103 s of a 170 s run. It now pushes through the hook with only `rails`, `format`, `lint` and `types` selected, in three files that run as parallel steps (`tools/test_pre_push*.sh`); the longest takes about 3.2 s alone. A `ds` spawn costs about 150 ms (mean of 10 runs of one `ds` verb, 2026-11-12), so a check that can run in-process belongs in the bun suite, not in a shell script that calls `ds` in a loop.
- **`tools/ci.sh` runs its steps in parallel.** After `pnpm install` it keeps up to one step per core running (`CI_JOBS` sets the number), in CI as on a laptop, and prints the results in step order. 31 steps use about 60 CPU-seconds, and on 10 cores `bash tools/ci.sh all` took 10.1 to 11.3 s at load averages of 10 to 48 on 2026-11-12, against about 25 s before `c3396fd` moved `node-tests` to CI, folded coverage into the suites and split the hook test. A test writes only inside its own temp directory, or two steps collide; a dossier test runs `ds` in-process through `ds()` in `plugins/dossier/tests/kit.ts`, in a temp repo that `repo()` makes with its own ledger variables.
- **Under `set -o pipefail`, do not pipe into `grep -q`.** `grep -q` exits on the first match, the writer can die of SIGPIPE (status 141), and the pipeline fails. Under load this made a dossier shell test fail 5 runs in 16; use `grep -q <pattern> <<<"$text"`. The `pipe-grep` step (`tools/pipe_grep.sh`) exits 1 on a pipe into a quiet `grep` (`-q`, `--quiet`, `--silent`) on one line of a tracked shell file; it skips a line that starts with `#`. It is a text scan: it misses a pipe continued onto the next line and a `-q` after a flag argument or the pattern (`grep -m 1 -q`), and it flags the same text inside a string or a heredoc.
- **Never test documentation.** A grep asserting a README contains a phrase catches nothing and breaks on every edit.
- **A recorded number is a claim, and decays like one.** Counts written into a finding are rarely re-probed, so a stale one quietly becomes evidence for a conclusion it never supported. Record the command beside the count, and re-run it before the count justifies a change.

## How this improves

The mechanism, not a wish list.

- **The suite review.** Once a week, `/suite-review` — a skill in this repo's `.claude/skills/`, not shipped — reviews every plugin skill on evidence. `census.py opportunities` finds the sessions where a skill's trigger occurred, and the review reads what happened in the ones that skipped it. A skill is cut only when its trigger occurs, it goes unused, and the outcome without it is as good (D53); a use count alone decides nothing, because a skill's script can run with no Skill call (F15). Each review writes one §O row with its actions, a prediction and a check-by date, and the next review confirms it or reverts the change. The review also reads the Claude Code changelog for capabilities that could replace a skill and deprecations that touch one.
- **The ratchet.** A bug becomes a row plus a check that fails until it is fixed. `ds:backprop` is the steps. A check that must hold for good is a guard check, which every `ds verify` runs.
- **Survey cadence.** A source in [`INSPIRATIONS.md`](./INSPIRATIONS.md) is re-read when its row passes 60 days, and a §F fact is re-checked on the same clock; each re-read stamps the row with the date, changed or not. `tools/check_rows.py` warns on both and exits 0. That file carries the adoption order, what each source gave us, and what we refused from it — the corrections pass matters more than the survey, and it has caught an overstated gap in one direction and a source mined without being credited in the other.
- **Consolidation bias.** When research proposes more surface, the answer is usually less. Research once proposed growing nine dossier verbs to fourteen; dossier has six skills (D3).
- **Say why, where the hooks allow it.** TIGER_STYLE says "always motivate, always say why." Full-line comments are blocked in this rig, so the why lives in commit subjects and in `RESEARCH.md`'s decision rows instead. Two commits four minutes apart — `chore(dossier): bump 0.1.0 to 0.1.1 (force cache refresh)` then `fix(dossier): drop version pin (commit SHA = version)` — carry an entire design decision in their subject lines.

## Rationale outlives the dossier

A decision is finished when a later session, holding none of the context, stops re-proposing what was already rejected. **So a rejected alternative is part of the decision, and stays as durable and as visible as the decision itself.** D1 is the worked example: a versionless manifest drew a P0 to add `version` back, three weeks after the reason it was removed had gone quiet.

**The counterweight matters as much: durable is not accumulated.** That rule keeps refusals, not history. A ledger that grows a row every time someone changes their mind stops being read, and an unread ledger prevents no re-proposal at all — the same failure, reached the opposite way. A position that reverses is rewritten in place, carrying every alternative still worth refusing and dropping the ones we merely passed through. **Optimise these files to be read by someone with no memory of writing them.** Git holds the route; these files hold the destination and the roads deliberately not taken.

The ledger format has the same gap: a dossier's constraints and rejected options go quiet when it is archived — readable if you go looking, invisible if you do not. **The plugins do not yet close this.** It is an open stride in `RESEARCH.md`, labelled unimplemented rather than described as though it works. The shape it wants: decisions survive their dossier, surface at session start beside the `ds triage --start` output, and — where a rejected alternative is mechanically detectable — a re-adoption attempt is caught by a run, the way a guard check catches a broken invariant at `ds verify`.

## Lineage

[`CREDITS.md`](./CREDITS.md) — every person and project whose work is here, one row each, and the one place that credits them. A new source gets its row there in the commit that brings it in.

[`INSPIRATIONS.md`](./INSPIRATIONS.md) — one row per source: what we took, what we refused and why, and the date we last looked. Each re-read stamps it, so "we are still current" carries a date instead of a feeling. It also holds the adoption order: native or built-in first, absorb second, third-party last and by default never.

## Non-goals

- **No fusion.** The two plugins stay separable.
- **No required adapters in whetstone.** It needs nothing from the operator's rig. What dossier expects from the rig is one list, `plugins/dossier/ADAPTERS.md`.
- **No new operator verbs by default.** A skill must earn its place against the six that dossier has: `plan`, `program`, `build`, `ship`, `close`, `backprop` (D3).
- **No assumed host parity.** Claude Code is the supported distribution. A host needs its own working adapter and evidence before it joins that list (D78).
- **No third-party plugin dependencies.** See adoption order.
- **No version pinning.** The commit SHA is the version. See `RESEARCH.md`.
