---
name: anti-slop
description: Polish a TypeScript or JavaScript change with anti-slop's oxlint rules, linting only the lines the change adds, and offer the permanent install where the project already runs oxlint. Use when the user says anti-slop, deslop, polish or slop pass.
---

# anti-slop — lint the lines a change adds, then fix them

anti-slop is [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop): 18 oxlint rules for patterns that AI-written TypeScript tends to have, such as `unknown` returns, chained casts, `typeof` outside a type guard and two passes over an array. This skill runs them, with `oxc/no-accumulating-spread`, on a change, and leaves the project's files and config untouched.

TypeScript and JavaScript only: `.ts .tsx .mts .cts .js .jsx .mjs .cjs`. For any other language, say that this skill does not apply, and go on with the request without it.

## Run the pass

From inside the repository, with the branch the change will merge into as the base:

```bash
CLAUDE_PLUGIN_DATA="${CLAUDE_PLUGIN_DATA}" "${CLAUDE_PLUGIN_ROOT}"/bin/anti-slop --base <base>
```

The first run installs oxlint and `@oxlint/plugins` 1.98.0 into `${CLAUDE_PLUGIN_DATA}/anti-slop`, or into `${XDG_CACHE_HOME:-~/.cache}/whetstone/anti-slop` when that variable is empty. A later run installs again only when the skill's `package-lock.json` changes. Each run copies the rules into its own temporary folder there and removes it after.

The change is every line added since the merge base of `<base>` and HEAD, committed or not, plus every line of each untracked file. oxlint reads the whole of each changed file; the script lists only the findings on changed lines and counts the rest. The `ignorePatterns` of a `.oxlintrc.json` at the repository top apply when it parses as plain JSON; no other config is read.

| exit | output |
| ---- | ------ |
| 0 | `SLOP: CLEAN <k> file(s), <m> on other lines` |
| 1 | one `path:line: <rule>: <message>` line per finding on a changed line, then `SLOP: FOUND <n> on changed lines, <m> on other lines, <k> file(s)` |
| 64 | no `--base`, a base that does not resolve, no merge base with HEAD, or not a git work tree |
| 69 | the install failed: `anti-slop: npm ci failed: <reason>`; or oxlint gave no JSON result, or exited other than 0 or 1, such as a plugin that did not load: `anti-slop: oxlint: <line>`, its first stdout line, else its last stderr line |

`<k>` counts the TS/JS files the change touches, before ignore patterns. An `OFFER:` line can follow the summary; see the install section.

## Fix the findings

1. Fix each `require-readable-spacing` finding first: add the blank line at the line it names, by hand. Do not use `--fix`: it fixes every finding in the file, old lines included.
1. Fix the other findings on changed lines, one rule at a time. Read the message: each names the fix it wants, such as parsing a value at its boundary into a named type.
1. Do not suppress a rule, weaken its severity, add a cast, or launder a type through `unknown` or `any` to make a finding go away.
1. Run the project's checks again, then the pass once more.
1. A finding that has no fix within the rule above stays. Report it with its line and the reason; do not loop on it.

Leave findings on old lines alone: they belong to another change.

## Install the rules for good

`OFFER:` prints when a tracked `package.json` lists `oxlint` and no oxlint config registers anti-slop. Pass the offer to the user; install only when they say yes.

To install, follow `vendor/install-anti-slop.md` in this skill's folder, steps 1 to 5, with `vendor/scripts/install.mjs` as its script. Skip its paragraph that recommends cloudflare/oxlint-config before a fresh install. The install pins `@oxlint/plugins` to the project's own oxlint version, and turns on the 5 Effect rules only when the project depends on `effect` directly; the polish pass runs no Effect rule.

`vendor/` is anti-slop's install skill at commit `63dbb09`, with its MIT licence; `vendor/UPSTREAM.md` lists the copied files and the changes.

## Honesty labels

| claim | enforced by |
| ----- | ----------- |
| a finding on a changed line is listed | code — `bin/anti-slop` exit 1 |
| the project's files stay untouched by the pass | code — the config and rules live in `${CLAUDE_PLUGIN_DATA}/anti-slop` |
| each fix keeps to the rule: no suppression, no cast, no laundered type | model-judgment — no script reads the fix |
| a finding left after one round is reported, not looped on | model-judgment |
| the offer is passed on, and the install waits for a yes | model-judgment |
