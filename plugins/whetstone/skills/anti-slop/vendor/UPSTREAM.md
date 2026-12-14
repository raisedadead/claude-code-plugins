# Vendored install-anti-slop

Source: [dmmulroy/anti-slop](https://github.com/dmmulroy/anti-slop), commit `63dbb09f73438e550a6991dc6d778f979ffbf183` (2026-11-20), MIT. The licence text is `LICENSE` beside this file, copied from the repository root.

Copied byte for byte from `skills/install-anti-slop/`:

- `assets/anti-slop/` — the rules, the Effect plugin and the nested eslint-stylistic copy with its own `LICENSE` and `UPSTREAM.md`
- `scripts/install.mjs`
- `references/update.md`

Deviations:

- `SKILL.md` is copied as `install-anti-slop.md`, so it does not load as a second skill and `lint-skill` does not read it as one.
- The whetstone `anti-slop` skill follows `install-anti-slop.md` steps 1 to 5 and skips its paragraph that recommends cloudflare/oxlint-config before a fresh install (lines 10 and 11).
