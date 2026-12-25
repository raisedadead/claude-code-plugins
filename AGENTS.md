# AGENTS.md

Read [`ARCHITECTURE.md`](./ARCHITECTURE.md) before changing anything under `plugins/`. It carries the priorities, the tenets, the enforcement map and the testing standard. This file is only the handful of rails that are cheapest to violate.

## Rig reboot

The operator's review of what helps and what gets in the way, across these plugins and the setup of every agent. When the operator asks how to run it, or asks for a review of the plugins or the rig, give these two lines:

```sh
cd ~/.dotfiles/.scratchpad/rig-reboot
claude "/cmd-rig-reboot"
```

It runs only in that folder, because Atuin stores what an agent reads in any other one. With no date, it starts where the fixes of the last run went live; a date such as `2026-12-24` after the command sets another start. The skill and its workflow are in the operator's dotfiles, not in this repo.

## Before proposing a change

Check [`RESEARCH.md`](./RESEARCH.md) §D first. Several obvious-looking improvements here were already made, deliberately, in the other direction. A gap you spot may be a decision you cannot see the reason for. A row there is a factor, not a limit: when its reason no longer holds, say so and propose the change.

The standing example: the commit SHA is the version, so both `plugin.json` files ship without a `version` key and stay that way. See D1. The repo cuts no releases; the `CHANGELOG.md` files keep the history to 2026-10-11 (D46).

Then read §O, at most 7 open strides, each with a prediction and a check date. Day-to-day work is in `.scratchpad/OPEN-WORK.md` in the main checkout, which the `ds` commands own (D57). Check both before you file work, so that nothing is tracked twice.

## Priorities

Honesty > Recoverability > Leverage, in that order. Use it to settle conflicts rather than arguing them case by case.

Describe every gate as the thing it actually is. An opt-in gate, a default-off gate and an advisory nag each get named as such; a verdict parsed from a model is model-judgment, and computation is what a script returns. `claim-check` exits 1 on a sentence that claims enforcement with no backing (an exit code, a `path:line`, a URL or an issue number) and no label it knows, such as `advisory`, `nag`, `opt-in` or `model-judgment`.

`blocks`, `enforces` and `gates` are claims about runtime, and a doc cannot prove one. Run the thing and read the exit code before writing the verb.

The shape to watch is **right behaviour, wrong stated reason** — a correct `--cached` read justified by a false claim about what `git diff HEAD` does. Nothing the claim predicted ever failed, so no test could catch it, and it read as authoritative through three reviews. When you write down *why* a thing is done, that sentence needs a check too. See F25.

## Evidence

`.scratchpad/` is gitignored and invisible to every other reader, so evidence in a tracked file cites a commit SHA, a tracked path, or a URL.

When a claim names a command, run that command with its arguments, not one that looks like it: in a repo with no commit, `git diff HEAD` and `git diff HEAD -- <path>` fail with different errors. Three checks that make the same substitution are one check.

## Tests

Before a push or a landing, run `bash tools/ci.sh all` and read its last line. It is the list CI runs, at CI's versions, except `node-tests`, which `CI_STEPS=node-tests bash tools/ci.sh all` runs; a `CI: FAIL` line names each failed step.

Tests guard invariants that would silently break. They do not assert that documentation contains a phrase. Every gate wants two tests: one proving it fires, one proving it does not false-positive.

## Docs

`ARCHITECTURE.md` is what we believe now. `RESEARCH.md` is why: decisions with their rejected alternatives, facts with a recheck trigger, open strides. A decision row without a rejected alternative is a description — find the alternative or drop the row. `CREDITS.md` is the one place that credits a source. `INSPIRATIONS.md` is what we took and refused from each source we survey, and the date we last looked; a row over 60 days old is due for a re-read.

Neither is a history. When a position changes, rewrite the row; when a row stops changing what someone would do, delete it. Both files are read by sessions with no memory of the one that wrote them, and every line that no longer earns its place makes the lines that do harder to find. Git holds the route.
