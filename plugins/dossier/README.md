# dossier

One plan file per piece of work, and a `ds` command for every step that gives the same result each time. A model does only the judgement: the questions, the plan text, the code, the review and the conflicts.

A **dossier** is work that needs more than one session, and the folder that holds it: one focused change, with its own plan, tasks and end. A **program** is an ordered list of parts: dossiers, steps of the operator and checks. The operator starts a program.

- Skills: `/dossier:plan`, `/dossier:build`, `/dossier:ship`, `/dossier:close`, plus `/dossier:program` and `/dossier:backprop`.
- Hook: at session start, after `/clear` and on resume, `ds triage --start` shows lines ticked in Reminders, later work that is now due, lines out of shape, and dossiers whose plan changed after its check. It shows nothing when there are none. It does not run after compaction.
- Commands: `ds help`. File shapes: [`FORMAT.md`](FORMAT.md). How a dossier turn ends: [`TURN.md`](TURN.md).

The plugin is built for one operator's rig. It names the whetstone agents (`whetstone:plan-checker`, `whetstone:reviewer`, `whetstone:security-reviewer`, `whetstone:gatherer`, `whetstone:whetstone-doubter`) and keeps its ID counter under `~/.local/state/ds/`. See [`ADAPTERS.md`](ADAPTERS.md).
