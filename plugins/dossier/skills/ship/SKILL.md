---
name: ship
description: Review the dossier branch, fold fixups, land through the rig and watch CI. Without the rig, hand off after review. Invoke when the user says "ds:ship", "ship the dossier", or when ds next exits 4.
---

# ds:ship

Run each `ds` command below in the dossier worktree, as `cd <worktree path> && ds ...`.

1. `ds check` must print `CHECK: OK`. On `CHECK: FAIL`, fix each failed check yourself:
   - Pick the `done` agent task whose planned commit's paths hold the fix. `git branch -r --contains <sha of that planned commit>` must print nothing.
   - Run `ds mission <id>`. Fix the check in the dossier worktree, only in the paths the mission names, and commit with its `fixup!` command. Run `ds verify <id>`, then `ds check` again.
   - End the turn as `TURN.md` says, with a Do card that names each failed check, only when no `done` agent task's paths hold the fix, its planned commit is pushed, or `ds check` fails again after your fix.
2. When this session has already reviewed the branch and `ds handoff` names the landing or `ds shape`, the PASS still holds: go to step 4. When it names `whetstone:security-reviewer`, only that review is missing. `ds pack review` writes the review pack. Another session's record is history, not a review of this session's work. Spawn one `whetstone:reviewer` agent with the repo path, the branch, the base, the head SHA and the pack path; it computes the diff itself and treats the pack as context. It writes the findings file that the pack names, which holds a `REVIEWED:` line and ends with one `VERDICT: PASS` or `VERDICT: CHANGES` line. If the rig requires a second role, repeat with `ds pack review --agent whetstone:security-reviewer`: the pack names that agent's findings file. Finish each review before writing the next pack.
3. For each role, check that this run wrote the assigned file for the pack's `REVIEWED:` line. A stale file or missing reply is not a result. Run `ds record review <findings>`. It computes the verdict from the `blocker` and `major` lines and logs it. PASS sets `state: ship`. Only the rig can remember the reviewer's reply for landing.
   - Exit 2 with `the findings file says VERDICT:`: the reviewer's `VERDICT:` line disagrees with its finding lines. Resume the same reviewer once with SendMessage to correct that line, then record again. A second mismatch goes to the operator. Any other exit 2 is a usage error: fix the command.
   - On PASS and on CHANGES: read the finding lines of the file. The reply names each finding that you refused or left unfixed when it changes the result or leaves a risk, with its reason, and counts the rest. The last `minor` line of old gaps is one of the findings.
   - On CHANGES: fix each accepted finding as step 1 fixes a failed check: a `fixup!` commit on the `done` agent task whose planned commit's paths hold the fix, then `ds verify <id>`. Come back to step 1.
   - A fix that adds a file or a design goes back to the plan, and so does one whose planned commit is pushed, or that no planned commit's paths hold: add a task with `ds add`, plan its commit, run the plan step that `ds handoff` names, build it with `/dossier:build`, and come back to step 1. A fix that adds a file or a design also gets one plan check before its build. Run steps 4 and 5 of `/dossier:plan`, with no subtraction pass, right after `ds check --baseline` is green and before any `ds amend`: an amend first would let the build start with open blocks.
4. Without the rig's review hook and landing tools, stop here even on PASS. Give the operator `ds path`, `ds ship-args`, `git rev-parse HEAD`, and the findings paths and verdicts. Ask the rig session to check the worktree and head and resume at step 1 with its own review. Do not copy review records or loop back into ship on `turn: go`.
5. In the rig, after all required reviews pass, run `ds shape`. It folds each `fixup!` into its planned commit. Stop on a refusal. Read `ds ship-args` again. Check the worktree, branch and base against the intended target.
   - Use `mcp__rig__land` with `repo`, `branch`, `title` for the rig's normal landing base. When the operator's landing rules, in your own instructions, call for a PR, give `mcp__rig__ship` all four fields, including `base`. Call the tool with no further ask; the approval is the operator's part. When the tool refuses and names a next step, such as a session plan, take that step and call it again. Stop when the operator says no. Never substitute a shell push or merge.
   - Follow the actual result, not the tool name. If it says `Next: ci-wait`, run that command from the main checkout for the exact pushed SHA, even on a cleanup failure. The worktree and branch may already be gone. Do not push twice. On `NETWORK`, run the command that it names once, then start `ci-wait` again. On a partial failure or any other result but `OK:` or `NONE:`, stop with the reason and next action. Otherwise end the turn from the main checkout, with `--dossier <slug>` on each `ds` command. Skip step 6.
6. For a successful PR push, use the branch name the tool returns. Run `ds ci` in the background. It waits for the CI runs of the branch tip and checks the parent repository too for a fork.
   - Exit 0 (`CI: OK` or `CI: NONE`): end the turn as `TURN.md` says.
   - Exit 1: add one task per failed run with `ds add`, plan its commit, run the plan step that `ds handoff` names, and build it with `/dossier:build`. The fix is a new planned commit.
   - Exit 2: report its error line.
   - Exit 3, a run that waits for approval: end the turn as `TURN.md` says; its Do card holds the URL. Run `ds ci` again only after the operator replies.
   - Exit 3, a run that has not ended: run `ds ci` again in the background, once for the branch tip. A second such exit 3 ends the turn as `TURN.md` says; its Do card holds the URLs that `ds ci` printed. Run `ds ci` again only after the operator replies.

Before you end each turn, read `${CLAUDE_PLUGIN_ROOT}/TURN.md`. It says how a dossier turn ends.

Fixes after the first push become new planned commits. `ds shape` does not rewrite a pushed commit.
