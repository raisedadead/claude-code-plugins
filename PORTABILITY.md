# Porting Dossier and Whetstone

**Claude Code is the supported host.** The experimental omp and Pi packages provide skills, commands, session triage, skill lint reminders, specialist roles and claim verification. They do not supply the rig’s independent approval, landing or cleanup tools.

## What belongs where?

A **host** loads a plugin and delivers events. An **adapter** translates those events into calls the plugin understands. The **rig** is the operator’s environment: it supplies permissions, review records and landing tools. A new host needs an adapter, not a copy of the rig.

```mermaid
flowchart TB
    accTitle: The two Claude Code hooks
    accDescr: Dossier runs its bundled command in the active worktree. Whetstone reads skill files independently. Both return optional context.
    subgraph Dossier
        S[Session start] --> D[Claude hook] --> T[startSession]
        T --> C[Bundled ds] --> L[Shared ledger]
    end
    subgraph Whetstone
        E[Edit or Write] --> W[Claude hook] --> R[createSkillReminder]
        R --> F[Skill and siblings]
    end
    T -. reminder .-> A[Session context]
    R -. reminder .-> A
```

- **Dossier:** the [hook](./plugins/dossier/hooks/register.ts) knows when Claude cleared a session. [Session operations](./plugins/dossier/engine/session.ts) know which `ds` commands to run and when to stay quiet.
- **Whetstone:** the [hook](./plugins/whetstone/hooks/register.ts) selects tool events. The [reminder](./plugins/whetstone/hooks/skill-lint.ts) reads through two operations, `read` and `list`. It reports findings for the edited skill, not its siblings, and on the first skill edit of a session (in Claude Code, also of each helper) it also points to `skill-smith`'s writing guide; the host supplies the key. No Dossier install is needed.

Both reminders are advisory. Their absence is not a clean bill of health. See [when Claude skips hooks](./README.md#hooks).

## Try one package

Use Node 22.18+ from the checkout. Choose one host and one plugin per build. The destination must be new. The packages do not depend on the checkout name or on a Claude installation.

```sh
out=$(mktemp -d)
node tools/package-native.ts omp dossier "$out/dossier"
node tools/package-native.ts pi whetstone "$out/whetstone"
```

```mermaid
flowchart TB
    accTitle: Two ways to invoke one packaged skill
    accDescr: The host discovers a prefixed skill. A namespaced command reads that same file on demand and forwards arguments. Bundled executables stay separate from the task worktree.
    C["/dossier:build"] --> E["index.ts"]
    E --> S["skills/dossier-build/SKILL.md"]
    N["/skill:dossier-build"] --> S
    S --> P["Instructions and user arguments"]
    P -->|Resolve from skill folder| B["runtime/bin/ds"]
    B -->|Work in project| W["Active worktree"]
```

| Host | Load the local directory | Example command | Native skill |
| --- | --- | --- | --- |
| omp | `omp plugin link "$out/dossier"` | `/dossier:build` | `/skill:dossier-build` |
| Pi | `pi install "$out/whetstone"` | `/whetstone:grill cache policy` | `/skill:whetstone-grill cache policy` |

These install commands change your profile. Use a disposable profile for experiments. Both hosts refer to the package directory, so keep it in place while installed. To swap the examples, change the host and plugin arguments and choose a fresh destination.

The [builder](./tools/package-native.ts) packages the existing skill bodies and references. The [extension](./tools/native/index.ts) preserves namespaced commands in `ds handoff` output. It sends arguments as text, never as a shell command. A busy interactive session gets a follow-up. [Pi print and JSON modes](./tools/native/pi.ts) expand the original input instead: a one-shot run can shut down before a follow-up starts.

Dossier’s `runtime/bin/ds` prefixes the shell’s `PI_SESSION_ID` with `omp-` or `pi-`. Without a session ID it selects no pin. Whetstone’s `runtime/bin/` contains its standalone tools. The package does not modify `PATH`. Use the bundled executable rather than a similarly named rig shim.

`node --test tools/test_native.ts tools/test_handoff.ts` exercises [moved packages](./tools/test_native.ts) and [one shared worktree](./tools/test_handoff.ts) without a model. It does not launch a host or approve a landing.

To check the installed host itself, run `node tools/smoke-native.ts omp` or `node tools/smoke-native.ts pi`. The [offline smoke test](./tools/smoke-native.ts) uses disposable profiles and scripted replies on loopback. It exercises a namespaced command and a specialist reading a real file. It does not test model quality, production permissions or landing.

## Update or roll back

Keep the previous directory until you have checked the replacement in a new process. Build into a fresh directory. Do not overwrite a linked package or load both copies. These commands change the selected profile.

| Local package | Detach the old copy | Attach the new copy |
| --- | --- | --- |
| omp | `omp plugin uninstall "@raisedadead/$product"` | `omp plugin link "$new/$product"` |
| Pi | `pi remove "$old/$product"` | `pi install "$new/$product"` |

Set `product` to `dossier` or `whetstone`; `old` and `new` are absolute parent directories. Use the corresponding host’s output in each. Restart, check there is just one command and skill per name, and verify the skill directory is in the new package. Roll back by detaching the new copy and linking or installing the retained one. To uninstall, detach only. A missing command after a swap calls for checking the profile and paths, not deleting the ledger.

**Claude Code:** keep `dossier@raisedadead-plugins` and `whetstone@raisedadead-plugins`. After green CI, refresh the marketplace and both plugins through the rig. For a disposable local marketplace, use `claude plugin marketplace update raisedadead-plugins`, then `claude plugin update <product>@raisedadead-plugins` per product and restart. Verify `installPath` and file contents. To restore prior contents, publish a reviewed revert through the same process; the restored tree has a new commit SHA. Do not edit cache directories.

**If the repository moves:** change the marketplace source URL, not the marketplace name. Review the [catalog](./.claude-plugin/marketplace.json), [Dossier](./plugins/dossier/.claude-plugin/plugin.json) and [Whetstone](./plugins/whetstone/.claude-plugin/plugin.json) metadata, [install instructions](./README.md#install), [Whetstone links](./plugins/whetstone/README.md), CI references and the rig refresh script’s repository selector. Check remotes, worktrees, registered marketplace sources, the `ds` shim and linked package paths. Rehearse fresh install and update separately. A local path move does not test a GitHub redirect.

## Which session owns the work?

A **pin** is a session’s selection of a live dossier. It is neither a lock nor approval. Two sessions can select the same dossier.

| Location | What lives there |
| --- | --- |
| Plugin root | `cli/ds` and its engine. Resolve the executable here, not in the user’s repo. |
| Event working directory | The worktree where the command runs. It determines which branch is checked out. |
| Main checkout | The shared register, plans and archives under `.scratchpad/`. |
| User state directory | A pin per session ID, pointing to a dossier folder. |

```mermaid
sequenceDiagram
    accTitle: Carrying a pin across a Claude clear
    accDescr: The end event supplies the old ID. On clear the new session attempts the transfer once, then runs triage even if the transfer failed.
    participant H as Claude Code
    participant A as Dossier hook
    participant D as Bundled ds
    H->>A: End for clear, old ID
    H->>A: Start after clear, new ID and cwd
    opt Both IDs available
        A->>D: pin --from old --session new
        D-->>A: Pin carried, absent or failed
    end
    A->>D: triage --start
    D-->>A: Output and exit status
    A-->>H: Prior context plus any reminder
```

Startup and resume run triage without transferring a pin. Compaction skips both operations. Failed triage contributes no context, even if it printed partial output.

**Example:** an omp child process inherits a Claude session ID. Pass `DS_SESSION_ID=omp-42` to that child, not the parent shell. On a branch with no matching dossier, `ds path` can now select the pin for `omp-42`. An explicit dossier or a unique matching branch still wins. See [ID rules](./plugins/dossier/ADAPTERS.md) and [pin storage](./plugins/dossier/FORMAT.md).

## What changes across hosts?

**Clear and new are different requests.** Clear keeps the selected dossier. New starts independently. The branch and explicit dossier selection rules still apply to both.

```mermaid
flowchart TB
    accTitle: Clearing a session without losing the selected dossier
    accDescr: Claude and Pi can carry the pin to a replacement session. An omp clear retains its identity. A separate new session receives no transfer. All paths run fresh triage.
    A[Claude clear] -->|Old and new IDs| P[Attempt pin transfer]
    B[Pi clear] -->|Replacement setup| P
    C[omp clear] --> K[Keep session ID]
    D[Native new session] --> N[No transfer]
    P -->|Even on failure| T[Run triage]
    K --> T
    N --> T
```

| Event | [omp](./plugins/dossier/native/omp.ts) | [Pi](./plugins/dossier/native/pi.ts) |
| --- | --- | --- |
| Startup | Main session only | Startup, not extension reload |
| New or resume | `session_switch` | `session_start` with reason `new` or `resume` |
| `/clear` | Built-in `session_clear` after reset | Dossier command; Pi creates a session and runs setup only if the switch proceeds |
| Fork or compaction | No fresh triage | No fresh triage |

The [native adapter](./plugins/dossier/native/triage.ts) attaches a nonempty reminder once, at the next `before_agent_start` for that session. It does not replace the system prompt or start a model turn. An abandoned session’s pending reminder does not follow a switch.

**Skill edits:** both hosts append findings to the successful tool result, preserving earlier output. [omp](./plugins/whetstone/native/omp.ts) uses the paths the tool reports as written, not the patch text. [Pi](./plugins/whetstone/native/pi.ts) resolves the input path from the active working directory. Only local files are read. Failed calls, reads and shell commands produce no reminder. The next successful edit checks the file again. The first successful skill edit of a session also gets the writing-guide line, also when the lint is clean; with no session ID, the first one since the extension loaded does.

## Who runs a specialist?

Whetstone owns the [six role definitions](./plugins/whetstone/agents). Dossier names them; it never bundles a replacement. Send the pack or question, not the conversation that produced it. Keep the returned handle for one correction if `ds record` reports a verdict mismatch.

```mermaid
flowchart TB
    accTitle: Specialist dispatch and evidence ownership
    accDescr: Each host starts an independent role from the same definition. Its allowed tools can produce an assigned file. A missing file stops the review. The reply cannot grant approval.
    R[Role and mission] --> O[omp task]
    R --> P[Pi agent]
    O --> H[Role and host tool checks]
    P --> H
    H --> F{Assigned file written?}
    F -->|Yes| D[ds record checks severity]
    F -->|No| X[Stop and report missing evidence]
    D -->|Verdict mismatch| C[Correct in same child once]
```

| | [omp](./plugins/whetstone/native/omp-roles.ts) | [Pi](./plugins/whetstone/native/pi-roles.ts) |
| --- | --- | --- |
| Dispatch | `task` with `agent: "whetstone-reviewer"` and a line `Whetstone evidence: /absolute/path/to/.scratchpad/check.md` in the mission | `whetstone_role` with `role: "whetstone:reviewer"`, `mission` and `evidence` |
| Model | Host roles `@slow`, `@task`, `@smol` for Opus, Sonnet and Haiku assignments | Selected Pi model, separate agent and transcript |
| Correction | Write to the original `agent://` handle. The child sends its corrected reply to the parent’s address. | Repeat role and file with `resume` and the correction. Same session and model only. The last eight handles live in memory until used or shut down. |
| Tools | Agent frontmatter plus child `tool_call` checks. `read` handles permitted URLs. | Active role tools only, via Pi’s `executeTool` and its normal checks. No raw tool implementations. |

**Before dispatch:** create the evidence directory. For a plan or review, use the exact path in the pack. For a review, start the host in the repo: the pack prints the diff command that the child may run. Other roles can run without a file. The [shared checks](./plugins/whetstone/native/roles.ts) limit writes to the named scratch file. A child cannot delegate, edit in place or run an arbitrary shell command. Bash probes cover Git identity and `git diff --no-ext-diff --no-textconv <sha>..<sha>` only. Missing tools and refused probes are gaps, not evidence.

These checks apply to the packaged roles, not the parent or other agents. They are not an OS sandbox. Use a trusted profile and checkout: [omp searches local definitions before packaged ones](https://github.com/can1357/oh-my-pi/blob/v19.7.1/packages/coding-agent/src/task/discovery.ts#L131-L206). A shadowing definition is not the packaged reviewer. Pi’s child uses the host model registry, not the parent’s request-level extensions. Stop if the task requires a permission or source the host cannot provide.

## What earns a ruling?

The [Claude workflow](./plugins/whetstone/workflows/verify-claims.js) supplies the algorithm for all hosts. The [builder](./tools/native/workflow.ts) wraps its body as a function. The [native runner](./plugins/whetstone/native/research.ts) schedules at most four children at once and checks their JSON replies. No second implementation decides how to merge claims or match IDs.

```mermaid
flowchart TB
    accTitle: Claim verification and missing evidence
    accDescr: A question starts independent gatherers. Supplied claims skip gathering. Each batch gets a fresh grounder. Missing or unquoted rulings stay unruled, and only confirmed rows support the report.
    Q[Question] --> S[Gatherers find sources]
    S --> D[Keep first source per claim]
    D -->|No claims| E[Return error and gaps]
    D --> B[Batch claims]
    A[Supplied claims] --> B
    B --> G[Fresh grounder per batch]
    G -->|Valid ID and quote| V[Model verdict]
    G -->|Missing or failed| U[UNRULED]
    V --> R[Ordered rows and tally]
    U --> R
```

- **omp:** in JS `eval`, import the named `verifyClaims` export from the package’s `runtime/native/omp-run.ts`. Call `print(await verifyClaims(agent, args))`. The [runner](./plugins/whetstone/native/omp-run.ts) uses the kernel’s own `agent()` and waits for each child. The gatherer runs on `@smol` here, not on Sonnet as in Claude Code: omp’s `agent()` takes only an exact `provider/model-id`, so the runner does not pass the workflow’s `model`.
- **Pi:** call `whetstone_verify_claims` with the same arguments. Without an active `web_fetch` tool, the adapter marks sources containing `http://` or `https://` as `UNRULED` and keeps local rulings in the batch. Use explicit URLs: a bare domain or publication title does not identify how the source was accessed.
- **Example arguments:** `{"question":"Which default changed?","claims":[{"claim":"Retries default to two","source":"config.ts:18"}],"batch":5}`. Omit `claims` to gather first.

A valid quote is required, not proof the quote is accurate. Verification is model-judgment. Keep the probes, notes and `grounding.md` required by [research-report](./plugins/whetstone/skills/research-report/SKILL.md). Correct anything other than `CONFIRMED` from its source or label it `UNVERIFIED:`. The adapter does not install a web provider.

## Why can a passing review still need review?

A passing findings file can set `state: ship`. It cannot authorize landing. The rig keeps review history and session trust separately.

```mermaid
flowchart TB
    accTitle: Three readers of review evidence
    accDescr: A native review hands off to a full review in the rig. Dossier reads a file and history; the rig uses session memory for its review decision.
    N[Native findings] -->|Handoff| F[Full review in rig]
    F --> A[Findings file]
    A --> D[ds record review]
    D --> S[Worklog and state]
    F --> R[Reviewer reply]
    R --> J[reviews.jsonl]
    J --> H[ds handoff]
    R --> M[Session memory]
    M --> L[Rig review check]
```

- **Findings:** `VERDICT: PASS` is model-judgment. [Record review](./plugins/dossier/cli/ship.ts) checks the severity labels. On a mismatch (exit 2), ask the same reviewer to correct it once. On CHANGES (exit 1), fix each accepted finding with a `fixup!` commit on its done row. Only a fix with a new file or design, or one that no unpushed planned commit covers, goes back to the plan. On PASS and on CHANGES, the reply names each finding refused or left unfixed that changes the result or leaves a risk, with its reason, and counts the rest. When a PASS has `REVIEWED:` lines for the current worktree, one must name a commit with the tree of HEAD. Lines for other worktrees, or no lines, supply no target evidence.
- **History:** [handoff](./plugins/dossier/cli/handoff.ts) looks for a reviewer PASS for the branch tip: for its tree, for its patch ID, or from before a small edit. It can also ask for a security review. [FORMAT.md](./plugins/dossier/FORMAT.md), Rows, has the conditions. [Pack review](./plugins/dossier/cli/ship.ts) does not read it: each pack holds the whole branch diff, and names a fresh findings path if the previous file exists. Neither a history entry nor `turn: go` proves permission.
- **Trust:** where the rig requires review, it checks the latest matching verdict per role in this session and Git common directory. It matches the tree or a nonempty patch ID with the same base. Guarded changes need both reviewer and security reviewer. The permission prompt is a separate decision.

**Changing hosts:** send the outputs of `ds path`, `ds ship-args` and `git rev-parse HEAD` plus findings paths and verdicts. Do not send pins or copy `reviews.jsonl`. In the rig, verify the worktree and head, run `ds check`, then start each required role with `ds pack review` (add `--agent whetstone:security-reviewer` for security). Follow [ship](./plugins/dossier/skills/ship/SKILL.md) in that session. The handoff is a skill instruction, not a lock on raw Git or `ds`.

## Which landing route ran?

After review, `ds shape` folds local fixups without changing the tree. The [rig](./plugins/dossier/ADAPTERS.md) selects the route. Read the tool result: a request for a PR can fast-forward when PRs are disabled.

```mermaid
flowchart TB
    accTitle: Follow the result of the rig tool
    accDescr: A refusal stops the turn. A PR push uses branch CI. A fast-forward uses the exact commit even if cleanup failed.
    A[Shape and check target] --> R[Rig decision and prompt]
    R -->|Denied or push failed| X[Stop and report]
    R -->|PR opened| P[ds ci on public branch]
    R -->|Base pushed| F[ci-wait on main and SHA]
    P -->|Green but unmerged| W[Wait for merge]
    F -->|Cleanup failed| X
    P -->|CI problem| X
    F -->|CI problem| X
```

Use the returned public branch after a rename. `ds ci` exit 3 can mean approval is due or the run is still active. Retry only the latter, once. The rig’s `ci-wait` has its own statuses; do not interpret them as `ds ci` exits. A push can succeed before cleanup fails. Report what remains rather than pushing again.

## Who closes the dossier?

`ds handoff` names the next step. `ds turn` decides whether the session can take it. A close suggestion is not permission to remove a worktree.

```mermaid
flowchart TB
    accTitle: Who acts on a close suggestion?
    accDescr: A ready operator step or an unlanded tip stops automatic close. Otherwise the turn rules apply. Worktree cleanup depends on whether the work shipped.
    C[Close suggested] -->|Operator due or unlanded tip| W[Wait]
    C -->|Turn allows| G{Landing and CI known?}
    G -->|No| W
    G -->|Yes| A[ds close]
    P[Explicit stop] -->|Rows settled| A
    A -->|Shipped| R[Rig removes remaining trees]
    R -->|Tool absent or refused| T[Report retained paths]
    A -->|Stopped| K[Keep worktrees]
```

- **Landing:** green CI on a pushed branch does not mean it landed. `ds turn` can start the close procedure if the tip is on the remote base or if neither a local nor a remote-tracking tip remains. The latter accommodates squash merges but cannot distinguish a merge from a discarded branch. Confirm landing and CI independently; if either is unknown, keep the dossier and worktrees. [Ship procedure](./plugins/dossier/skills/ship/SKILL.md) · [Turn rules](./plugins/dossier/TURN.md)
- **Review:** a plain `ds close` of a plan with planned commits exits 1 without a reviewer PASS: in the review record for a branch tip it can see, else a newest `record review` line in the worklog that is PASS (a later CHANGES exits 1). `ds close --drop "<reason>"` closes a stopped dossier as dropped with no review.
- **Archive:** settle `now` and `next` rows first. `ds close` carries `wait` and `later` rows and their notes into the register under the same IDs. It archives the dossier, not the worktree. [Close procedure](./plugins/dossier/skills/close/SKILL.md)
- **Program:** a map of dossiers, operator steps and checks has its own lifetime. Use `ds program close` once all mapped lines are done or dropped. [Program format](./plugins/dossier/FORMAT.md#programmd)

## What must another host prove?

Run the same cases through the native adapter. Keep the distinction between a simulated event, a real command in a temporary repo and a live host integration.

| Surface | Evidence to reuse | What still needs a host |
| --- | --- | --- |
| Installation | [Relocated CLI and worktree](./plugins/dossier/tests/test_portability.ts) · [Package checks](./tools/test_native.ts) | Exercise install, replacement, rollback and removal in disposable profiles. Check for shadowing in the intended profile. |
| Session lifecycle | [Startup cases](./plugins/dossier/tests/session.contract.ts) · [Claude](./plugins/dossier/tests/register.test.ts) · [Native](./plugins/dossier/tests/test_native_session.ts) | Check session transitions again when upgrading a host. |
| Skill authoring | [Edit sequences](./plugins/whetstone/tests/skill-lint.contract.ts) · [Native](./plugins/whetstone/tests/test_native_lint.ts) | Check the installed edit modes and path formats, not just the event name. |
| Specialists | [Role grants and omp](./plugins/whetstone/tests/test_native_roles.ts) · [Pi](./plugins/whetstone/tests/test_pi_roles.ts) | Check the installed profile for name collisions, allowed tools and model selection. |
| Research | [Claim cases](./plugins/whetstone/tests/verify-claims.contract.ts) · [Native](./plugins/whetstone/tests/test_native_research.ts) | Verify the cited sources independently. A parsed ruling does not establish accuracy. |
| Review and landing | [Cross-host worktree](./tools/test_handoff.ts) · [Review records](./plugins/dossier/tests/test_review.ts) · [Handoff and CI](./plugins/dossier/tests/test_handoff.ts) | Recheck session trust, actual permissions and route in the rig. |
| Close | [Archive cases](./plugins/dossier/tests/test_commands.ts) · [Program cases](./plugins/dossier/tests/test_program.ts) | Exercise shipped and stopped worktrees separately with the rig. |

If a host lacks a required capability, name the gap. Do not substitute a prompt for a permission or a model’s account of a command for its result.
