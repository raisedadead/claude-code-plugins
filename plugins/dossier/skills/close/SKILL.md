---
name: close
description: Close a dossier after its work is shipped or stopped. Invoke when the user says "ds:close" or "close the dossier", or when every task is done, waiting or later.
argument-hint: '"<one line>"'
---

# ds:close

Distinguish shipped work from an explicit stop. For a ship, confirm landing and the CI result first. A pushed PR, a missing branch, `state: ship` or a `close:` suggestion alone is not proof. If uncertain, keep the dossier and worktrees and hand off to the rig. Before archiving, note the dossier and lane worktree paths; use the main checkout if the rig already removed the branch.

1. Settle each open task first: `ds done <id>`, `ds set <id> later "until <YYYY-MM-DD>"`, or `ds set <id> drop "<reason>"`. Name each task that you drop or delay, with the reason, in the reply. A task that waits for a trial becomes `later "until <the day the trial ends>"`: do not keep the dossier open for it. Ask the operator about each line under `### Not in this dossier` in the notes (`### Parked` in an older plan): a register line with `ds add "<title>" --register --state later --tail "until <YYYY-MM-DD>"`, or dropped.
2. Write one line that says what the dossier delivered.
3. `ds close "<that line>"`. It refuses open tasks, and a branch with planned commits that has no reviewer PASS (the review record for a branch tip it can see, the worklog for one it cannot). For a stop, `ds close --drop "<reason>"` writes `drop` and needs no review. It moves the tasks that are waiting or later to `OPEN-WORK.md` with the same IDs, writes the line, moves the folder to `_archive/` and prints triage.
4. The triage lists the whole ledger. Settle only what came from this dossier or waited on it. Name the other lines that are due or out of shape to the operator, and leave them as they are.
5. After a ship, use the rig's `mcp__rig__worktree_remove` only for the remaining worktrees of this dossier. On refusal or a missing tool, report the paths still present and stop. Do not substitute shell removal. A stopped dossier keeps its worktrees until the operator asks.

A program closes with `ds program close <slug> "<one line>"`, not `ds close` (`/dossier:program`, its last step).
