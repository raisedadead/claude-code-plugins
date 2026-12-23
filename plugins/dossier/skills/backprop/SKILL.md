---
name: backprop
description: Turn a bug into a task and a check, so it cannot come back. Invoke when the user says "ds:backprop", "bug:", or reports a defect found after a dossier shipped.
argument-hint: <bug description>
---

# ds:backprop

A bug is a task plus a check.

1. Find the root cause: read the failing path and its callers yourself.
2. Write a check that fails today because of the bug. Add it to `## Checks`. Set its `guard` to `no`: a guard must pass at the baseline, and this check fails there. If it must hold for good, make its command run a test that stays in the repo.
3. `ds add "Fix <bug>"`. Plan its commit in `## Commits`, and tie the check to the task.
4. Run the plan steps again from `ds lint` (see `/dossier:plan`): the new check and commit change the plan, so it needs a green baseline of its new text, and `ds amend` if it had a plan check.
5. Build it with `/dossier:build`.

With no live dossier, look at the size. A fix that fits in one session gets no dossier: write the failing test in the repo, fix the cause and keep the test. For a larger fix, add a line with `ds add "<title>" --register`, then start its dossier with `/dossier:plan`, with `--adopt O<N>` on `ds new`, so that the bug keeps one line.
