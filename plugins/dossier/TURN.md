# The end of a dossier turn

Each turn of `/dossier:plan`, `/dossier:build` and `/dossier:ship` ends here.

A refusal, missing rig capability or unresolved landing takes precedence over `turn: go`. End on the requested handoff or refusal instead of starting the same step again. A turn decision is not permission to land or delete worktrees.

1. Run `ds turn`. Print none of its lines.
2. A turn with a Decide card ends on that card, also on `turn: go`. It starts no step and prints no other card.
3. On `turn: go`, start the step on the `next:` line, or the `/dossier:close` step on the `close:` line when there is no `next:` line, unless one of these holds: the last `ds` command before `ds turn` exited 1 or 2; the last run in this turn of a `ds` command exited 3 (except the first `ds ci` exit 3 of a branch tip for a run that has not ended); the step's helper or background command still runs. A finished task, a long turn or a milestone is no reason to stop.
4. Else end the turn on one Do card, last: one step per `card:` line, in order. Before the `card:` step of the `next:` line, or last when there is none, add the URL or command that a `ds` exit 3 names, `gh auth login` for `gh failed: HTTP 401`, and each failed check of a `CHECK: FAIL` that still stands. Leave out the `card:` step of the `next:` line after such an exit, after a failed `ds` command, or while a helper or background command runs.
5. With no card step, print no card. Report the error line of a failed `ds` command, and each `blocked:` line (as waiting, and for what) and each `ci:` line, with no card.

Each turn says each choice you made in it that changes the result or leaves a risk, with the reason, and counts the rest, above the card when there is one.

A dossier turn prints no other card and no line after the card.
