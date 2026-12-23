# Build loop for a ready dossier

Follow the steps in order. The plan header gives the dossier branch and its base.

1. Make the dossier worktree, unless `git worktree list` shows it. From the repo, run `wt switch --create <dossier branch> --base <base> --no-cd`. `git worktree list` prints its path. The session stays in the main checkout: run each `ds` command below as `cd <worktree path> && ds ...`. `ds` finds the dossier from any worktree of this repo. Never build in the main checkout.
2. In the dossier worktree, run `ds anchors` once. It makes one empty commit for each planned commit. It refuses a plan that is not ready for its current text: one with no passing plan check when it needs one, or with no green baseline. It also sets `state: build`: until then `ds next`, `ds mission` and `ds verify` exit 1.
3. Run `ds lanes`. It groups the planned commits whose paths are apart. The first lane builds in the dossier worktree. For each other lane, run `wt switch --create <lane branch> --base <dossier branch> --no-cd`.
4. Run `ds next`. It prints the next task.
   - Exit 1: the plan is not ready for its text: go to `/dossier:plan`. Or `the build is not started: run ds anchors in the worktree of <branch>`: run step 2.
   - Exit 3: no agent task is ready. Release each agent task in `wait` whose tail names a task that is done with `ds set <id> next`, and run `ds next` again. Else end the turn as `TURN.md` says.
   - Exit 4: no open task is left, apart from paused ones, which the close carries to the register. End the turn as `TURN.md` says. The next step is `/dossier:ship`, which runs `ds check` first and fixes a failed check.
5. In the task's lane worktree, run `ds mission <id>`. It writes the task file. Read it and make the change it names, in that worktree and only in its paths. Commit with the exact command in the task file: `git commit -m "fixup! <subject>"`.
6. In the same worktree, run `ds verify <id>`.
   - PASS: read the diff against the task and its plan line. Then run `ds done <id>`.
   - FAIL: fix it from the failure, and verify again.
   - The same failure twice: the diagnosis is wrong. Find another cause, fix that, and verify again. When that fails too, run `ds set <id> wait "<reason>"` and go on.
7. When a lane with its own worktree is done, run `ds integrate <lane>`. If a conflict stops it, fix the conflict markers in the paths it names and `git add` them. Run `GIT_EDITOR=true git -C <worktree> rebase --continue`, then run `ds integrate <lane>` again.
8. Go back to step 4.

A task in no planned commit, such as a decision, is closed with `ds done <id> --cite "<decision>"`. A task in a planned commit closes only through `ds verify <id>` and `ds done <id>`: `ds set <id> done` and `--cite` exit 1 on it.

If a ds command exits 3, the dossier waits on the operator or on tasks that are not done. End the turn as `TURN.md` says.

Each report names the task and the dossier path. End each turn as `TURN.md` says.
