---
name: grill
description: Interview the user about a plan, a design or a decision, from the problem to a settled answer on every branch, with a recommended answer for each question. Use when the user asks to be grilled or interviewed, or a request has several readings that change what gets built.
---

# grill — settle every decision before the work starts

In a repository with `.scratchpad/dossier/`, use `/dossier:plan`: it runs this interview and writes the answers into the plan.

Map the request as a **design tree**: the goal is the root, and each decision branches into the decisions that depend on it. The **frontier** is every decision whose prerequisites are settled — the questions you can ask now without a guess at an answer you have not heard.

## Steps

1. **Start from the problem.** The first question is why: the problem and whom it hurts, the goal, and the result that shows that it is solved. A request that names only the work to do ("move X to Y") does not answer it. Ask it before any question about scope, method or details, alone and with no recommendation: a recommendation serves a goal, and there is none yet. Skip a part only when the user's own words answer it, and then quote them. Anthropic names the same three things: "Give Claude the goal, the reasons behind it, and completion criteria." ([Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/))
1. **Find the facts yourself.** A question the repository, the tools or the web can answer is a fact, not a decision. Look it up, or send a helper for web research, a slow read or a wide search. Ask only what the session cannot settle. Done when each open node is a fact with its source or a decision for the user.
1. **Ground a decision costly to reverse.** For a decision costly to reverse, such as a data migration, a dropped column, a public interface or a deploy that cannot roll back, and only then, do this before you ask it. Write a fact sheet `facts.md` in the task's scratch folder, one row per fact: what ran, what it printed, the control that would show the opposite, its limits, and its kind (observed, doc or inference). Write it also when nothing here can be observed: then its rows are doc and inference rows. Spawn one fresh `whetstone-grounder` for the whole sheet; it runs each observed row and its control again. Then run `whetstone:doubt-pass` on the decision. A cheap decision gets no sheet and no grounder.
1. **Ask one section per turn.** A section is the decisions of the frontier that share their facts. Take the section that the most open decisions depend on. Ask it as one Decide card, in the format below, then end the turn and wait for the answers. When the session's output style defines a Decide card, use that card; it outranks this one. Number the decisions across sections, so a later card starts at the next number. Write each question in plain English: what the choice is, what each option does, and which one you pick and why, with no fact IDs and no cross-references such as "19(a)". Put the recommended option first, as (a), labelled `Recommended:`. It names what backs it: the `path:line`, the command or the URL you checked. A taste call says so.
1. **Recompute the frontier.** Each answer settles nodes and unblocks others. Keep the list of settled decisions, and ask none of them twice. When an answer changes a premise, re-derive each earlier recommendation that rested on it, and ask again only the ones that change, with the answer that changed them. A decision that depends on an open one waits for the card after its parent is answered. "Discuss more" on a decision splits it into the decisions it hides; ask them as new numbered decisions.
1. **Pass over the set.** After the last section, read every decision together against the constraints the user stated and for anything still unclear. Ask each conflict, each broken constraint and each unclear decision as a new question on one Decide card. Repeat until a pass finds nothing. Each pass ends on its card, so the user bounds the loop; a pass with no question ends it.
1. **Stop on an empty frontier and a confirmation.** Every branch is visited and nothing is silently assumed: "It keeps asking until the answers add up to a spec." ([Best practices](https://code.claude.com/docs/en/best-practices)) Summarise the decisions, one line each, with the reason. For work that needs more than one session, add the map: what is done by which date. Act only after the user confirms the summary in a one-question Decide card: (a) go ahead, (b) change a line.

```
<the fact that is dangerous now, with its source; omit when none>

<facts the section's decisions share, one bullet each, with source; omit when none>

**Decide** · <section topic>
1. <question, one sentence>
   - (a) Recommended: <option>. <what it changes or costs>, backed by <source>
   - (b) <option>. <what it changes or costs>
2. <question>
   - ...
Reply one line per question, such as `1: a`.
```

- Write each fact once, above the decisions that use it.
- End the card on the reply line. Nothing follows it.

## A decision the user cannot answer

When a decision needs someone outside the conversation, write a questionnaire for that person with [questionnaire.md](reference/questionnaire.md). Mark the decision as waiting on it, and go on with the branches that do not depend on it.

## Honesty labels

| claim                                       | enforced by                                              |
| ------------------------------------------- | -------------------------------------------------------- |
| a fact is looked up, not asked              | model-judgment — no script tells a fact from a decision  |
| a recommendation names what backs it        | model-judgment — this skill has no check for it |
| no recommendation comes before the goal     | model-judgment — this skill has no check for it |
| a fact sheet only for a decision costly to reverse | model-judgment — the session judges the cost; no script reads it |
| a settled decision is not asked twice       | model-judgment — the list of settled decisions is the session's own |
| the frontier is empty                       | model-judgment — no fixed tree exists to check against   |
| the user confirmed                          | model-judgment — the confirmation is the user's own text |
