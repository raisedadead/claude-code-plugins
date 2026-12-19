# Build loop for a ready dossier

Follow the steps in order. The plan header gives the dossier branch and its base.

1. Make the dossier worktree. From the repo, run `wt switch --create <dossier branch> --base <base> --no-cd`. `git worktree list` prints its path. The session stays in the main checkout: run each `ds` command below as `cd <worktree path> && ds ...`. `ds` finds the dossier from any worktree of this repo. Never build in the main checkout.
2. In the dossier worktree, run `ds anchors` once. It makes one empty commit for each planned commit. It refuses a plan that is not ready for its current text: one with no passing plan check when it needs one, or with no green baseline. It also sets `state: build`: until then `ds next`, `ds mission` and `ds verify` exit 1.
3. Run `ds lanes`. It groups the planned commits whose paths are apart. The first lane builds in the dossier worktree. For each other lane, run `wt switch --create <lane branch> --base <dossier branch> --no-cd`.
4. Run `ds next`. It prints the next row.
   - Exit 1: the plan is not ready for its text: go to `/dossier:plan`. Or `the build is not started: run ds anchors in the worktree of <branch>`: run step 2.
   - Exit 3: no agent row is ready. Release each agent row in `wait` whose tail names a row that is done with `ds set <id> next`, and run `ds next` again. Else end the turn as `TURN.md` says.
   - Exit 4: no open row is left, apart from paused rows, which the close carries to the register. Run `ds check` in the dossier worktree. Then end the turn as `TURN.md` says.
5. In the row's lane worktree, run `ds mission <id>`. It writes the task file. Read it and make the change it names, in that worktree and only in its paths. Commit with the exact command in the task file: `git commit -m "fixup! <subject>"`.
6. In the same worktree, run `ds verify <id>`.
   - PASS: read the diff against the row and its plan line. Then run `ds done <id>`.
   - FAIL: fix it once from the failure.
   - A second FAIL: run `ds set <id> wait "<reason>"` and go on.
   - A change that grows to twice the `size:` in the row's notes: stop the row with `ds set <id> wait "grew to <n> lines, size <m>" --who H` and go on.
7. When a lane is done, run `ds integrate <lane>`. If a conflict stops it, fix the conflict markers in the paths it names and `git add` them. Run `GIT_EDITOR=true git -C <worktree> rebase --continue`, then run `ds integrate <lane>` again.
8. Go back to step 4.

A row in no planned commit, such as a decision, is closed with `ds done <id> --cite "<decision>"`. A row in a planned commit closes only through `ds verify <id>` and `ds done <id>`: `ds set <id> done` and `--cite` exit 1 on it.

If a ds command exits 3, the dossier waits on the operator or on rows that are not done. End the turn as `TURN.md` says.

Each report names the row and the dossier path. End each turn as `TURN.md` says.
