#!/usr/bin/env bash
set -euo pipefail

if ((BASH_VERSINFO[0] < 5)); then
	printf 'BASH: tools/ci.sh needs bash 5 or later; this is %s\n' "$BASH_VERSION" >&2
	exit 1
fi
cd "$(git rev-parse --show-toplevel)"
job="${1:-all}"
case "$job" in dossier | tools | whetstone | all) ;; *)
	printf 'usage: tools/ci.sh <dossier|tools|whetstone|all>; CI_STEPS="<step> ..." runs only those steps\n' >&2
	exit 64
	;;
esac

pin() {
	local found
	found="$(sed -nE "$2" "$1" | sort -u)"
	if [[ ! $found =~ ^v?[0-9]+(\.[0-9]+)*$ ]]; then
		printf 'PIN: no single %s pin found in %s\n' "$3" "$1" >&2
		exit 1
	fi
	printf '%s' "$found"
}

WORKFLOW=.github/workflows/ci.yml
NODE_PIN="$(pin "$WORKFLOW" "s/^ *node-version: '([0-9.]+)'$/\1/p" node)"
SHELLCHECK_PIN="$(pin "$WORKFLOW" "s/^ *SHELLCHECK_VERSION: '(v[0-9.]+)'$/\1/p" shellcheck)"
ACTIONLINT_PIN="$(pin "$WORKFLOW" "s/^ *ACTIONLINT_VERSION: '(v[0-9.]+)'$/\1/p" actionlint)"
ZIZMOR_PIN="$(pin requirements-dev.txt 's/^zizmor==([0-9.]+)$/\1/p' zizmor)"

if [[ ${CI:-} == true ]]; then
	py=(python3)
	claude=(claude)
	ruff=(ruff)
	zizmor=(zizmor)
else
	if [[ "$(node --version 2>/dev/null)" != "v$NODE_PIN" ]]; then
		if ! command -v fnm >/dev/null || ! fnm exec --using "$NODE_PIN" -- node --version >/dev/null 2>&1; then
			printf 'NODE: CI runs node %s; install fnm, then run: fnm install %s\n' "$NODE_PIN" "$NODE_PIN" >&2
			exit 1
		fi
		exec fnm exec --using "$NODE_PIN" -- bash tools/ci.sh "$@"
	fi
	BUN_PIN="$(pin "$WORKFLOW" "s/^ *bun-version: '([0-9.]+)'$/\1/p" bun)"
	if [[ $job != tools && "$(bun --version 2>/dev/null)" != "$BUN_PIN" ]]; then
		printf 'BUN: CI runs bun %s; this is %s\n' "$BUN_PIN" "$(bun --version 2>/dev/null || printf 'not installed')" >&2
		exit 1
	fi
	if ! command -v uv >/dev/null; then
		printf 'PYTHON: install uv; the local run uses it for the Python and ruff that CI runs\n' >&2
		exit 1
	fi
	PYTHON_PIN="$(pin "$WORKFLOW" "s/^ *python-version: '([0-9.]+)'$/\1/p" python)"
	CLAUDE_PIN="$(pin "$WORKFLOW" 's/.*@anthropic-ai\/claude-code@([0-9.]+).*/\1/p' claude-code)"
	RUFF_PIN="$(pin requirements-dev.txt 's/^ruff==([0-9.]+)$/\1/p' ruff)"
	py=(uv run -q --no-project --python "$PYTHON_PIN" python)
	claude=()
	ruff=(uvx "ruff@$RUFF_PIN")
	zizmor=(uvx "zizmor@$ZIZMOR_PIN")
fi

if [[ ${CI:-} != true && -z ${CI_LIST:-} && $job != tools ]]; then
	claude_bin="$(npx -y --prefer-offline -p "@anthropic-ai/claude-code@$CLAUDE_PIN" sh -c 'command -v claude')" || {
		printf 'CLAUDE: npx could not resolve @anthropic-ai/claude-code@%s\n' "$CLAUDE_PIN" >&2
		exit 1
	}
	claude=("$claude_bin")
fi

JOBS="${CI_JOBS:-$(getconf _NPROCESSORS_ONLN)}"
if [[ ! $JOBS =~ ^[1-9][0-9]*$ ]]; then
	printf 'CI_JOBS must be a positive number, not %s\n' "$JOBS" >&2
	exit 64
fi

set -m
LOGS="$(mktemp -d "${TMPDIR:-/tmp}/ci.XXXXXX")"
stop() {
	local pid
	for pid in $(jobs -p); do kill -TERM -- "-$pid" 2>/dev/null || true; done
	rm -rf "$LOGS"
}
trap stop EXIT
trap 'report; exit 130' INT
trap 'report; exit 143' TERM
started=$EPOCHREALTIME
known=" "
names=()

step() {
	local name="$1"
	shift
	if [[ $known == *" $name "* ]]; then
		printf 'STEP: two steps are named %s\n' "$name" >&2
		exit 1
	fi
	known+="$name "
	if [[ -n ${CI_LIST:-} ]]; then
		printf '%s\n' "$name"
		return 0
	fi
	[[ -z ${CI_STEPS:-} || " $CI_STEPS " == *" $name "* ]] || return 0
	names+=("$name")
	while (($(jobs -rp | wc -l) >= JOBS)); do wait -n || true; done
	(
		local begin=$EPOCHREALTIME code=0
		"$@" </dev/null >"$LOGS/$name.log" 2>&1 || code=$?
		printf '%s %s %s\n' "$code" "$begin" "$EPOCHREALTIME" >"$LOGS/$name.done"
	) &
}

seconds() {
	awk -v a="$1" -v b="$2" 'BEGIN { printf "%.1fs", b - a }'
}

report() {
	local name code begin end
	failed=()
	for name in "${names[@]}"; do
		code=1 begin=$started end=$EPOCHREALTIME
		[[ -f $LOGS/$name.done ]] && read -r code begin end <"$LOGS/$name.done"
		if [[ $code == 0 ]]; then
			printf 'ok %s %s\n' "$name" "$(seconds "$begin" "$end")"
		else
			failed+=("$name")
			printf 'FAIL %s %s\n' "$name" "$(seconds "$begin" "$end")"
			cat "$LOGS/$name.log" 2>/dev/null || true
			[[ -f $LOGS/$name.done ]] || printf 'the step stopped before it wrote a result\n'
			printf '\n'
		fi
	done
}

each() {
	local test
	for test in "$@"; do
		step "${test##*/}" bash "$test"
	done
}

shellcheck_at_pin() {
	if ! grep -q "version: ${SHELLCHECK_PIN#v}$" <<<"$(shellcheck --version)"; then
		printf 'shellcheck is %s; CI runs %s\n' "$(shellcheck --version | sed -n 2p)" "$SHELLCHECK_PIN"
		return 1
	fi
	shellcheck -x -P SCRIPTDIR "$@"
}

actionlint_at_pin() {
	if [[ "$(actionlint --version | sed -n 1p)" != "${ACTIONLINT_PIN#v}" ]]; then
		printf 'actionlint is %s; CI runs %s\n' "$(actionlint --version | sed -n 1p)" "$ACTIONLINT_PIN"
		return 1
	fi
	actionlint
}

every_test_named() {
	local missing=0 test dir
	while IFS= read -r test; do
		dir="${test%/*}"
		case "$dir" in
		plugins/*/tests) [[ $dir != plugins/*/*/tests && ${test##*/} == test_*.ts ]] && test="$dir/test_*.ts" ;;
		esac
		if ! grep -qF "$test" tools/ci.sh; then
			printf 'not named in tools/ci.sh: %s\n' "$test"
			missing=1
		fi
	done < <(git ls-files 'plugins/*/tests/test_*' 'tools/test_*' 'tools/*/test_*')
	return "$missing"
}

claim_check() {
	git ls-files -z '*.md' | grep -zv -e tests/fixtures/ -e skills/anti-slop/vendor/ | xargs -0 plugins/whetstone/bin/claim-check
}

validate() {
	"${claude[@]}" plugin validate plugins/dossier &&
		"${claude[@]}" plugin validate plugins/whetstone &&
		"${claude[@]}" plugin validate .
}

declare -A COVERAGE_FLOOR=([dossier]='96 93' [whetstone]='98 99')

bun_suite() {
	local plugin="$1" funcs lines out
	read -r funcs lines <<<"${COVERAGE_FLOOR[$plugin]}"
	if ! out="$(bun test --parallel --coverage --timeout 30000 "./plugins/$plugin/tests/"test_*.ts 2>&1)"; then
		printf '%s\n' "$out"
		return 1
	fi
	if ! bash tools/coverage_floor.sh "$plugin" "$funcs" "$lines" <<<"$out"; then
		printf '%s\n' "$out"
		return 1
	fi
}

if [[ $job == dossier || $job == whetstone || $job == all ]]; then
	step install pnpm install --frozen-lockfile
	wait
fi

if [[ $job == dossier || $job == all ]]; then
	step dossier-tests bun_suite dossier
	if [[ ${CI:-} == true || -n ${CI_LIST:-} || " ${CI_STEPS:-} " == *" node-tests "* ]]; then
		step node-tests node_modules/.bin/vitest run --reporter=dot plugins/dossier/tests/test_*.ts plugins/whetstone/tests/test_*.ts
	fi
	step format node_modules/.bin/oxfmt --check
	step lint node_modules/.bin/oxlint --deny-warnings
	step types node_modules/.bin/tsc -p .
	step native-packages node --test tools/test_native.ts tools/test_handoff.ts
	step dossier-skills plugins/whetstone/bin/lint-skill plugins/dossier/skills
	step rails bash tools/rails_ceiling.sh
	step tests-named every_test_named
	step validate validate
	step dossier-mod "${claude[@]}" plugin test plugins/dossier
	step pre-push bash tools/test_pre_push.sh
	step pre-push-refusals bash tools/test_pre_push_refusals.sh
	step pre-push-worktree bash tools/test_pre_push_worktree.sh
	step dossier-shellcheck shellcheck_at_pin plugins/dossier/cli/ds tools/*.sh .githooks/pre-push
fi

if [[ $job == tools || $job == all ]]; then
	step rows-test "${py[@]}" tools/test_check_rows.py
	step rows "${py[@]}" tools/check_rows.py --base "${ROWS_BASE:-origin/main}"
	step census "${py[@]}" tools/census/test_census.py
	step ruff "${ruff[@]}" check tools
	step pipe-grep-test bash tools/test_pipe_grep.sh
	step coverage-floor-test bash tools/test_coverage_floor.sh
	step pipe-grep bash tools/pipe_grep.sh
	step actionlint actionlint_at_pin
	step zizmor "${zizmor[@]}" --offline --no-progress --persona pedantic .github/workflows
fi

if [[ $job == whetstone || $job == all ]]; then
	step whetstone-tests bun_suite whetstone
	each \
		plugins/whetstone/tests/test_run_slice.sh \
		plugins/whetstone/tests/test_claim_check_cli.sh \
		plugins/whetstone/tests/test_bin_wrappers.sh
	step whetstone-skills plugins/whetstone/bin/lint-skill plugins/whetstone/skills
	step whetstone-mod "${claude[@]}" plugin test plugins/whetstone
	step claim-check claim_check
	step whetstone-shellcheck shellcheck_at_pin plugins/whetstone/skills/*/scripts/*.sh plugins/whetstone/tests/*.sh plugins/whetstone/bin/*
fi

[[ -z ${CI_LIST:-} ]] || exit 0
wait
report
total=${#names[@]}
for name in ${CI_STEPS:-}; do
	[[ $known == *" $name "* ]] && continue
	failed+=("unknown-step:$name")
	total=$((total + 1))
done
took="$(seconds "$started" "$EPOCHREALTIME")"
if ((total == 0)); then
	printf 'CI: FAIL no-step-selected in %s\n' "$took"
	exit 1
fi
if [[ ${#failed[@]} -gt 0 ]]; then
	printf 'CI: FAIL %d of %d in %s — %s\n' "${#failed[@]}" "$total" "$took" "${failed[*]}"
	exit 1
fi
printf 'CI: ok %d steps in %s\n' "$total" "$took"
