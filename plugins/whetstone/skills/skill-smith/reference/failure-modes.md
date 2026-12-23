# Skill failure modes

Six ways a skill rots, from Matt Pocock's writing-for-agents, which [writing-for-agents.md](writing-for-agents.md) carries in full. `lint-skill` catches only a part of Sprawl: it warns on a body over 400 lines and fails one over 500. Read for the rest by hand.

| Mode                     | What it looks like                                                                 | Catch it by                                                                   |
| ------------------------ | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| **Premature completion** | The skill declares done before the work is actually verifiable.                    | Demand a checkable exit criterion — a command, count, or exit code.           |
| **Duplication**          | Two skills (or a skill and a rule) say the same thing; they drift apart over time. | One home per fact; every other mention points at it.                                         |
| **Sediment**             | Stale steps left in "just in case" after the process moved on.                     | Delete what the current process no longer runs.                               |
| **Sprawl** | One file carries too much: loosely-related jobs, or more live text than one run needs. | Split unrelated jobs by trigger. Move reference behind a pointer. |
| **No-op**                | A step that reads well but changes nothing — narration dressed as instruction.     | Ask what observable thing each step produces. Cut the ones that produce none. |
| **Negation**             | Prohibition framing that plants the behaviour it forbids (the pink-elephant problem).                    | Say what to do. Keep a prohibition where a hook denies the action, paired with the positive.              |

## Two more smells worth a glance

- **Router that lies** — a skill whose description promises a trigger it no longer handles, or omits one it does. Re-read the description against the body.
- **Buried reason** — the reason a step matters sits far from the step. Put it in the same sentence as the step.
