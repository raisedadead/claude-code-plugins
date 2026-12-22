---
name: research-report
description: Research a technical question with probes on the local system, web research by one helper per facet, a grounding pass on every load-bearing claim, and a report rendered as one HTML page. Use when the user asks for a research report, a design study or an evidence-backed recommendation about their own system.
---

# research-report — local probes, web evidence, grounded claims, one readable page

This skill joins probes on the user's own system with web research, checks each claim that the answer rests on, and renders one page. For a question about the web only, Claude Code has the built-in `/deep-research`: tell the user that they can type it instead.

## Before you start

The user invoked this skill by name: go on. Claude routed it: ask once, because the run spawns several agents and a workflow, then go on after a yes.

Work in `.scratchpad/research/<YYYY-MM-DD>-<slug>/`, the research directory. Every file this skill names goes there.

## Steps

1. **Probe the real system first.** Read the installed source, the schema, the config, the data volumes. Save each probe as `probes/<n>-<name>.md`: the exact command, its output, the date. Probes are read-only; confirm isolation before a probe that writes. Cap a long run at 5 minutes and record the cap. Done when every fact the question depends on locally has a probe file.
1. **Plan.** Write `plan.md`: the question in one sentence, the facets (3 to 6, no overlap), the deliverable shape and the stop rule (every facet reported, at most one gap round).
1. **Research the web.** Start one `whetstone:gatherer` per facet, all in one message, on Sonnet where the host takes a model. Give each one the question, its facet and the absolute path of its notes file, `notes/<facet>.md`.
1. **Check the stop rule.** A facet with no claims gets one gap round. Record a facet that is still uncovered as an open item.
1. **Ground every load-bearing claim.** List each claim the answer or a decision rests on, with its source (URL, `path:line` or command), about 20 to 40 claims. Run the `whetstone:verify-claims` workflow with `args: { question, claims, batch: 5 }`. For each claim that is not `CONFIRMED`, correct it from the source or mark it `UNVERIFIED:` in the report. Save the result as `grounding.md`.
1. **Write `report.md`** to the shape in [report-core.md](reference/report-core.md). Every number cites a probe, a `[key]` source or `UNVERIFIED:`.
1. **Render.** Run the `whetstone:html-report` skill on `report.md` to `report.html`, then read every figure it lists. Re-render after the last edit to `report.md`.
1. **Account for every agent you spawned**: arrived or pending.

Hand over: the HTML path, the answer in 3 to 5 bullets, and the count of `UNVERIFIED:` claims.

## Honesty labels

| claim                                                   | enforced by                                                            |
| ------------------------------------------------------- | ---------------------------------------------------------------------- |
| each claim gets a verdict                               | code — verify-claims marks a claim with no ruling `UNRULED`            |
| a verdict is correct                                    | model-judgment — a grounder reads the source                           |
| a broken diagram stops the render                       | code — `html-report` exit 1                                            |
| probes are read-only                                    | model-judgment — this prompt; no hook checks a probe                   |
