---
name: close
description: Close a dossier after its work is shipped or stopped. Invoke when the user says "ds:close" or "close the dossier", or when every row is done, waiting or deferred.
argument-hint: '"<one line>"'
---

# ds:close

1. Settle each open row first: `ds done <id>`, `ds set <id> later "until <YYYY-MM-DD>"`, or `ds set <id> drop "<reason>"`. Ask the operator about each line under `### Parked` in the notes: a register row with `ds add "<title>" --register --state later --tail "until <YYYY-MM-DD>"`, or dropped.
2. Write one line that says what the dossier delivered.
3. `ds close "<that line>"`. It refuses open rows. It moves the rows that wait or are deferred to `OPEN-WORK.md` with the same IDs, writes the line, moves the folder to `_archive/` and prints triage.
4. Settle each row that the triage lists.
5. After a ship, remove the dossier worktree and each lane worktree with the rig's worktree tool. A dossier that stopped keeps its worktrees until the operator asks.

A program closes with `ds program close <slug> "<one line>"`, not `ds close` (`/dossier:program`, its last step).
