#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BIN="$SCRIPT_DIR/../bin"
TMP="$(mktemp -d "${TMPDIR:-/tmp}/whet-bin.XXXXXX")"

cleanup() { rm -rf "$TMP"; }
trap cleanup EXIT

fail() {
	printf 'FAIL: %s\n' "$1" >&2
	exit 1
}

dangling() {
	local bin_dir="$1" wrapper target
	for wrapper in "$bin_dir"/*; do
		# shellcheck disable=SC2016
		target="$(sed -n 's|.*\$(cd "\$(dirname "\$0")/\.\." \&\& pwd)/\([^"]*\)".*|\1|p' "$wrapper")"
		if [[ -z $target || ! -f "$bin_dir/../$target" ]]; then
			basename "$wrapper"
		fi
	done
}

missing="$(dangling "$BIN")"
[[ -z $missing ]] || fail "wrappers point at no script: $missing"

mkdir -p "$TMP/bin"
# shellcheck disable=SC2016
printf '#!/usr/bin/env bash\nexec bash "$(cd "$(dirname "$0")/.." && pwd)/skills/x/run.sh" "$@"\n' >"$TMP/bin/gone"
[[ "$(dangling "$TMP/bin")" == "gone" ]] || fail "a wrapper pointing at a moved script must be reported"

git init -q "$TMP/repo"
printf 'x\n' >"$TMP/repo/a.py"
git -C "$TMP/repo" add a.py
out="$(cd "$TMP/repo" && "$BIN/tiger-check")" || fail "bin/tiger-check must exit 0 on a clean stage"
grep -q '^TIGER: CLEAN ' <<<"$out" || fail "bin/tiger-check must print TIGER: CLEAN on a clean stage"

mkdir -p "$TMP/plain"
code=0
(cd "$TMP/plain" && GIT_CEILING_DIRECTORIES="$TMP" "$BIN/anti-slop" --base main >/dev/null 2>&1) || code=$?
[[ $code -eq 64 ]] || fail "bin/anti-slop must exit 64 outside a git work tree, got $code"

printf 'ok test_bin_wrappers\n'
