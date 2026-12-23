---
name: close
description: Close a dossier after its work is shipped or stopped. Invoke when the user says "ds:close" or "close the dossier", or when every row is done, waiting or deferred.
argument-hint: '"<one line>"'
---

# ds:close

Distinguish shipped work from an explicit stop. For a ship, confirm landing and the CI result first. A pushed PR, a missing branch, `state: ship` or a `close:` suggestion alone is not proof. If uncertain, keep the dossier and worktrees and hand off to the rig. Before archiving, note the dossier and lane worktree paths; use the main checkout if the rig already removed the branch.

1. Settle each open row first: `ds done <id>`, `ds set <id> later "until <YYYY-MM-DD>"`, or `ds set <id> drop "<reason>"`. A row that waits for a trial becomes `later "until <the day the trial ends>"`: do not keep the dossier open for it. Ask the operator about each line under `### Parked` in the notes: a register row with `ds add "<title>" --register --state later --tail "until <YYYY-MM-DD>"`, or dropped.
2. Write one line that says what the dossier delivered.
3. `ds close "<that line>"`. It refuses open rows, and a branch with planned commits that has no reviewer PASS (the review record for a branch tip it can see, the worklog for one it cannot). For a stop, `ds close --drop "<reason>"` writes `drop` and needs no review. It moves the rows that wait or are deferred to `OPEN-WORK.md` with the same IDs, writes the line, moves the folder to `_archive/` and prints triage.
4. Settle each row that the triage lists.
5. After a ship, use the rig's `mcp__rig__worktree_remove` only for the remaining worktrees of this dossier. On refusal or a missing tool, report the paths still present and stop. Do not substitute shell removal. A stopped dossier keeps its worktrees until the operator asks.

A program closes with `ds program close <slug> "<one line>"`, not `ds close` (`/dossier:program`, its last step).
