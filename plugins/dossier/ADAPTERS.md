# ADAPTERS.md: what the plugin expects from the rig

Dossier targets one operator's rig. Claude Code supplies the host for that rig. The experimental omp and Pi packages include the same ledger commands, not the rig. A missing capability calls for a handoff, not a substitute.

| Part | Used by | Where it lives |
| --- | --- | --- |
| Agents `whetstone:plan-checker`, `whetstone:reviewer`, `whetstone:security-reviewer`, `whetstone:gatherer`, `whetstone:whetstone-doubter` | `/dossier:plan`, `/dossier:program`, `/dossier:ship` | the whetstone plugin |
| The read-only shell and scratch-only writes of those agents, which ship with `Bash` and `Write` | every spawn of them | the rig (`validators.ts`, from dot_claude ff36c41) |
| Skills `whetstone:grill`, `whetstone:doubt-pass` | `/dossier:plan` | the whetstone plugin |
| `wt switch --create --no-cd` for the dossier worktree and the lane worktrees | `/dossier:build` | worktrunk's `wt` |
| A landing decision and permission prompt. `land` takes `repo`, `branch`, `title` and resolves the base. `ship` takes the additional `base` for a PR. Both can fast-forward; follow the result, including any rename or `ci-wait` instruction. | `/dossier:ship` | the rig's `mcp__rig__land` and `mcp__rig__ship` |
| Review of the reply's `REVIEWED:` and `VERDICT:` lines. The rig keeps session records and appends history to `reviews.jsonl`. `ds` only reads the history. | `/dossier:ship` | the rig (`reviewlog.ts`, `landing.ts`) |
| The worktree tool, which removes a shipped worktree | `/dossier:close` | the rig's `mcp__rig__worktree_remove` |
| `ds` on PATH | every skill | the chezmoi shim `~/.bin/ds` |
| The ID counter `~/.local/state/ds/next-id` | `ds add` | this plugin |

**Across hosts:** use the package's `runtime/bin/ds`, not the shim. Share the dossier path, `ds ship-args` JSON, exact head and findings, never a session ID or approval. The receiving rig session checks the target, runs `ds check`, then `ds pack review` per required role. A saved PASS can change `ds handoff` without satisfying the rig. These are skill instructions, not additional checks in `ds shape` or `ds close`.

The rig reads `ds triage --json` and `ds rows --json --session <id>` for its band and its Work and Dossiers views. A command that a mod runs gets no `CLAUDE_CODE_SESSION_ID`, so the rig names the session with `--session`. FORMAT.md gives the shape of `ds rows`.

When launching `ds` from another host, pass `DS_SESSION_ID` to the child process. Use a stable host-prefixed id such as `omp-<id>` or `pi-<id>` and the same value for `--session` and `--from`. The whole id must be 1–80 ASCII letters, digits, underscores or hyphens. An empty or invalid value selects no pin, even if `CLAUDE_CODE_SESSION_ID` is set. `ds` does not use `PI_SESSION_ID` automatically.

The commands need Node 22.18 or later and git. `ds triage` uses `gh` to check `after pr` triggers, and skips them when `gh` fails. `ds ci` needs `gh`, and exits 2 when `gh` fails (`tests/test_handoff.ts`).
