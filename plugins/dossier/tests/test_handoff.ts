import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, test } from 'vitest'
import { checkedPlan, ds, file, planned, recordReview, repo, sh } from './kit.ts'

const PATH = process.env.PATH

function build(cwd: string, path: string, subject: string): void {
  mkdirSync(dirname(join(cwd, path)), { recursive: true })
  writeFileSync(join(cwd, path), 'x\n')
  sh(cwd, `git add ${path} && git commit -qm "fixup! ${subject}"`)
}

function built(cwd: string): string {
  const path = checkedPlan(cwd)
  ds(cwd, 'anchors')
  ds(cwd, 'mission', 'O1')
  build(cwd, 'src/b.ts', 'feat(b): add the b module')
  ds(cwd, 'verify', 'O1')
  ds(cwd, 'done', 'O1')
  ds(cwd, 'mission', 'O2')
  build(cwd, 'lib/c.ts', 'feat(c): add the c module')
  ds(cwd, 'verify', 'O2')
  ds(cwd, 'done', 'O2')
  subtracted(cwd)
  return path
}

function subtracted(cwd: string): void {
  ds(cwd, 'log', 'subtract: SUBTRACT: NOTHING TO CUT; took none')
}

function review(cwd: string, _path: string, verdict: string): void {
  recordReview(cwd, verdict)
}

function pushed(cwd: string): string {
  const bare = join(mkdtempSync(join(tmpdir(), 'ds-remote-')), 'acme', 'demo.git')
  sh(cwd, `git init -q --bare ${bare} && git remote add origin ${bare} && git push -q origin demo`)
  return sh(cwd, 'git rev-parse demo')
}

// A fake gh: each call prints the next answer file, and the last one repeats.
function gh(answers: string[], code = 0, parent: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), 'ds-gh-'))
  answers.forEach((answer, i) => writeFileSync(join(dir, `answer.${i}`), answer))
  parent.forEach((answer, i) => writeFileSync(join(dir, `up.${i}`), answer))
  writeFileSync(join(dir, 'parent'), parent.length ? '{"parent":{"name":"demo","owner":{"login":"up"}}}' : '{"parent":null}')
  const script = `#!/bin/sh
[ "$1" = --first-run ] && exit 0
echo "$*" >> ${dir}/calls
[ "$1 $2" = "repo view" ] && cat ${dir}/parent && exit 0
kind=answer
last=${answers.length - 1}
[ "$4" = up/demo ] && kind=up && last=${parent.length - 1}
n=$(cat ${dir}/n.$kind 2>/dev/null || echo 0)
f=${dir}/$kind.$n
[ -f "$f" ] && echo $((n + 1)) > ${dir}/n.$kind || f=${dir}/$kind.$last
cat "$f"
exit ${code}
`
  writeFileSync(join(dir, 'gh'), script)
  chmodSync(join(dir, 'gh'), 0o755)
  sh(dir, './gh --first-run')
  process.env.PATH = `${dir}:${PATH}`
  return dir
}

beforeEach(() => {
  process.env.DS_CI_APPEAR = '0'
  process.env.DS_CI_POLL = '0'
})

afterEach(() => {
  process.env.PATH = PATH
  delete process.env.DS_CI_APPEAR
  delete process.env.DS_CI_POLL
  delete process.env.DS_CI_LIMIT
  delete process.env.DS_NOW
})

test('a plan names what it still needs before the build', () => {
  const cwd = repo()
  const path = planned(cwd)
  assert.equal(ds(cwd, 'handoff').out, 'next: /dossier:plan — run ds check --baseline')
  ds(cwd, 'check', '--baseline')
  assert.equal(ds(cwd, 'handoff').out, 'next: /dossier:plan — ds pack plan and the plan check')
  const findings = join(dirname(path), 'f.md')
  const rulings = join(dirname(path), 'r.md')
  file(findings, 'Checks: block: x\nVERDICT: CHANGES\n')
  ds(cwd, 'pack', 'plan')
  ds(cwd, 'record', 'plan', findings)
  const rule = `next: /dossier:plan — rule on each finding of ${findings}, then ds amend <rulings file>`
  assert.equal(ds(cwd, 'handoff').out, rule)
  ds(cwd, 'record', 'plan', findings)
  assert.equal(ds(cwd, 'handoff').out, rule, 'a second CHANGES is no stop')
  const kept = join(dirname(path), 'checked-plan.md')
  const pack = join(dirname(path), 'pack-plan.md')
  const text = file(kept)
  const packed = file(pack)
  sh(cwd, `rm ${kept}`)
  assert.equal(ds(cwd, 'handoff').out, rule, 'the pack of the recorded hash holds the checked text')
  sh(cwd, `rm ${pack}`)
  assert.equal(ds(cwd, 'handoff').out, 'next: /dossier:plan — ds kept no checked text of this plan: ds pack plan and a fresh plan check')
  file(kept, text)
  file(pack, packed)
  file(rulings, 'block 1: refused: x is fine\n')
  assert.equal(ds(cwd, 'amend', rulings).code, 0)
  assert.match(ds(cwd, 'handoff').out, /\nnext: \/dossier:build$/)
  file(path, file(path).replace('| b-exists | `test -f src/b.ts`', '| b-exists | `test -s src/b.ts`'))
  ds(cwd, 'check', '--baseline')
  assert.equal(ds(cwd, 'handoff').out, 'next: /dossier:plan — the plan changed after its check: ds amend <notes file>')
  file(path, file(path).replace('"add b"', '"add b now"'))
  ds(cwd, 'check', '--baseline')
  assert.equal(ds(cwd, 'handoff').out, 'next: /dossier:plan — the Goal or the Scope changed: ds pack plan and a fresh plan check')
  file(path, file(path).replace('## Commits', '## Commitz'))
  assert.match(ds(cwd, 'handoff').out, /^next: \/dossier:plan — ds lint has \d+ problems$/)
})

function threeCommits(cwd: string): void {
  const path = planned(cwd)
  file(
    path,
    file(path)
      .replace('| feat(c): add the c module | O2 | lib/** |', '| feat(c): add the c module | O2 | lib/** |\n| feat(d): add the d module | O4 | src/d.ts |')
      .replace('| a-kept |', '| d-exists | `test -f src/d.ts` | exit 0 | no | O4 |\n| a-kept |')
      .replace('- O3 wait H', '- O4 next A Add the d module\n- O3 wait H'),
  )
  const findings = join(dirname(path), 'plan-check.md')
  file(findings, 'fine\nVERDICT: PASS\n')
  for (const step of [
    ['check', '--baseline'],
    ['pack', 'plan'],
    ['record', 'plan', findings],
  ])
    assert.equal(ds(cwd, ...step).code, 0, step.join(' '))
}

test('turn: go when the step may start, else stop with the card steps', () => {
  const cwd = repo()
  checkedPlan(cwd)
  const cards = 'card: [H] O3 Approve the PR\ncard: /dossier:build'
  assert.equal(ds(cwd, 'turn').out, `operator: O3 Approve the PR\nnext: /dossier:build\nturn: stop\n${cards}`)
  assert.equal(
    ds(cwd, 'turn', '--auto').out,
    `operator: O3 Approve the PR\nnext: /dossier:build\nturn: go\n${cards}`,
    'an --auto build starts beside an operator row',
  )
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.equal(ds(cwd, 'turn').out, 'next: /dossier:build\nturn: go\ncard: /dossier:build')
  ds(cwd, 'set', 'O100', 'wait', 'paused: after the release', '--who', 'H')
  assert.match(ds(cwd, 'turn', '--auto').out, /^held: .*\nturn: stop\ncard: ds set O100 next --who A$/)
  ds(cwd, 'set', 'O100', 'next', '--who', 'A')
  ds(cwd, 'set', 'O1', 'wait', 'after O2')
  ds(cwd, 'set', 'O2', 'wait', 'after O1')
  assert.match(ds(cwd, 'turn').out, /^blocked: O1 [^\n]*\nblocked: O2 [^\n]*\nturn: stop$/, 'blocked rows get no card')
  const big = repo()
  threeCommits(big)
  assert.equal(ds(big, 'turn').out, 'operator: pick the subtraction cuts; then ds log "subtract: ..."\nturn: stop\ndecide: the subtraction cuts')
})

test('handoff asks for the subtraction cuts only on a plan of three or more commits', () => {
  const cwd = repo()
  checkedPlan(cwd)
  assert.equal(ds(cwd, 'handoff').out, 'operator: O3 Approve the PR\nnext: /dossier:build', 'two commits: no cuts')
  ds(cwd, 'set', 'O2', 'wait', 'ds verify failed twice')
  assert.equal(ds(cwd, 'handoff').out, 'operator: O2 Add the c module · ds verify failed twice\noperator: O3 Approve the PR\nnext: /dossier:build')
  const big = repo()
  threeCommits(big)
  assert.equal(ds(big, 'handoff').out, 'operator: pick the subtraction cuts; then ds log "subtract: ..."', 'three commits')
  subtracted(big)
  assert.equal(ds(big, 'handoff').out, 'operator: O3 Approve the PR\nnext: /dossier:build')
})

test('the subtraction gate holds only while the dossier is in plan', () => {
  const cwd = repo()
  threeCommits(cwd)
  assert.match(ds(cwd, 'handoff').out, /^operator: pick the subtraction cuts/)
  ds(cwd, 'anchors')
  assert.equal(ds(cwd, 'handoff').out, 'operator: O3 Approve the PR\nnext: /dossier:build')
})

test('the baseline wants a check of done rows to pass, so a plan can grow after the build', () => {
  const cwd = repo()
  const path = built(cwd)
  file(path, file(path).replace('| a-kept |', '| d-exists | `test -f src/d.ts` | exit 0 | no | O4 |\n| a-kept |'))
  const baseline = ds(cwd, 'check', '--baseline')
  assert.equal(baseline.code, 0, baseline.err)
  assert.match(baseline.out, /OK b-exists \(built\): exit 0, want exit 0/)
  assert.match(baseline.out, /OK d-exists: exit 1, want anything but exit 0/)
  sh(cwd, 'rm src/b.ts')
  assert.match(ds(cwd, 'check', '--baseline').err, /FAIL b-exists \(built\): exit 1, want exit 0/)
})

test('a built branch walks review, shape, push, CI and close', () => {
  const cwd = repo()
  const path = built(cwd)
  assert.equal(ds(cwd, 'handoff').out, 'operator: O3 Approve the PR\nnext: /dossier:ship — review the branch')
  const findings = join(dirname(path), 'reviewer.md')
  file(findings, `REVIEWED: ${cwd} demo main..${sh(cwd, 'git rev-parse HEAD')}\nVERDICT: PASS\n`)
  assert.equal(ds(cwd, 'record', 'review', findings).code, 0)
  assert.match(ds(cwd, 'handoff').out, /review the branch$/, 'a findings file alone is not independent review evidence')
  review(cwd, path, 'CHANGES')
  assert.match(ds(cwd, 'handoff').out, /review the branch$/)
  recordReview(cwd, 'PASS', { agent: 'security-reviewer' })
  assert.match(ds(cwd, 'handoff').out, /review the branch$/)
  review(cwd, path, 'PASS')
  assert.match(ds(cwd, 'handoff').out, /ds shape folds 2 fixup! commits$/)
  ds(cwd, 'shape')
  assert.match(ds(cwd, 'handoff').out, /\nnext: \/dossier:ship — land demo$/)
  const sha = pushed(cwd)
  assert.match(ds(cwd, 'handoff').out, /\nnext: ds ci$/)
  gh(['[{"databaseId":1,"name":"ci","status":"completed","conclusion":"failure","url":"https://x/1"}]'])
  assert.equal(ds(cwd, 'ci').code, 1)
  assert.match(ds(cwd, 'handoff').out, /\nci: https:\/\/x\/1$/)
  assert.match(ds(cwd, 'turn').out, /\nci: https:\/\/x\/1\nturn: stop\ncard: \[H\] O3 Approve the PR$/, 'a failed CI run gets no card')
  gh(['[{"databaseId":2,"name":"ci","status":"completed","conclusion":"success","url":"https://x/2"}]'])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`)
  assert.equal(ds(cwd, 'handoff').out, 'operator: O3 Approve the PR\nclose: /dossier:close "<one line>"')
  assert.match(ds(cwd, 'turn').out, /\nturn: stop\ncard: \[H\] O3 Approve the PR\ncard: \/dossier:close "<one line>"$/)
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.match(ds(cwd, 'turn').out, /\nturn: stop\ncard: \/dossier:close "<one line>"$/, 'a pushed branch that has not landed is closed by the operator')
  ds(cwd, 'set', 'O3', 'wait', '--who', 'H')
  sh(cwd, `git update-ref -d refs/remotes/origin/demo`)
  assert.match(ds(cwd, 'handoff').out, /close: /, 'a pruned remote branch after the merge still reads as shipped')
  ds(cwd, 'add', 'Sign the release', '--who', 'H')
  assert.equal(ds(cwd, 'handoff').out, 'operator: O3 Approve the PR\noperator: O101 Sign the release')
  ds(cwd, 'set', 'O101', 'done', 'signed')
  sh(cwd, 'echo y > src/b.ts && git commit -qam "fix(b): one more"')
  assert.match(ds(cwd, 'handoff').out, /review the branch$/)
})

test('a branch that lands on the base by fast-forward goes to CI and close with no pull request', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  assert.match(ds(cwd, 'handoff').out, /\nnext: \/dossier:ship — land demo$/)
  const bare = join(mkdtempSync(join(tmpdir(), 'ds-remote-')), 'acme', 'demo.git')
  sh(cwd, `git init -q --bare ${bare} && git remote add origin ${bare} && git push -q origin main`)
  assert.match(ds(cwd, 'ci').err, /demo is not pushed/)
  sh(cwd, 'git switch -q main && git merge -q --ff-only demo && git push -q origin main && git switch -q demo')
  assert.match(ds(cwd, 'handoff').out, /\nnext: ds ci$/)
  const sha = sh(cwd, 'git rev-parse demo')
  const dir = gh(['[{"databaseId":2,"name":"ci","status":"completed","conclusion":"success","url":"https://x/2"}]'])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`)
  assert.match(file(join(dir, 'calls')), new RegExp(`--commit ${sha} `))
  assert.match(ds(cwd, 'handoff').out, /close: \/dossier:close/)
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.match(ds(cwd, 'turn').out, /\nturn: go\ncard: \/dossier:close "<one line>"$/, 'a branch whose tip is on the base is closed by the session')
})

test('after a land that deleted the branch, handoff and turn agree with ds next', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  const sha = pushed(cwd)
  gh(['[{"databaseId":2,"name":"ci","status":"completed","conclusion":"success","url":"https://x/2"}]'])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`)
  sh(cwd, 'git switch -q main && git merge -q --ff-only demo && git push -q origin main && git push -q origin --delete demo && git branch -d demo')
  assert.equal(ds(cwd, 'next').code, 3)
  assert.equal(ds(cwd, 'handoff').out, 'operator: O3 Approve the PR\nclose: /dossier:close "<one line>"')
  assert.match(ds(cwd, 'turn').out, /\nturn: stop\ncard: \[H\] O3 Approve the PR\ncard: \/dossier:close "<one line>"$/)
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.equal(ds(cwd, 'next').code, 4)
  assert.equal(ds(cwd, 'handoff').out, 'close: /dossier:close "<one line>"')
})

test('after a squash merge that deleted the branch, handoff and turn give the close step, not build', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  const sha = pushed(cwd)
  gh(['[{"databaseId":2,"name":"ci","status":"completed","conclusion":"success","url":"https://x/2"}]'])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`)
  sh(
    cwd,
    'git switch -q main && git merge -q --squash demo && git commit -qm "feat: demo" && git push -q origin main && git push -q origin --delete demo && git branch -D demo',
  )
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.equal(ds(cwd, 'next').code, 4)
  assert.equal(ds(cwd, 'handoff').out, 'close: /dossier:close "<one line>"')
  assert.equal(ds(cwd, 'turn').out, 'close: /dossier:close "<one line>"\nturn: go\ncard: /dossier:close "<one line>"', 'the session closes on its own')
})

test('a deleted branch with an open operator row gives no close step', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  pushed(cwd)
  sh(cwd, 'git switch -q main && git push -q origin --delete demo && git branch -D demo')
  file(path, file(path).replace('- O3 wait H Approve the PR', '- O3 next H Approve the PR'))
  assert.doesNotMatch(ds(cwd, 'handoff').out, /close:/)
})

test('a branch deleted locally but pushed and unlanded gives no close step', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  pushed(cwd)
  sh(cwd, 'git switch -q main && git branch -D demo')
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.equal(ds(cwd, 'handoff').out, 'next: ds ci')
})

test('a deleted branch with a ci line off the base gives no build step and no stale ci line', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  const sha = pushed(cwd)
  gh(['[{"databaseId":1,"name":"ci","status":"completed","conclusion":"failure","url":"https://x/1"}]'])
  assert.equal(ds(cwd, 'ci').code, 1)
  sh(cwd, 'git switch -q main && git push -q origin --delete demo && git branch -D demo')
  ds(cwd, 'set', 'O3', 'done', 'approved')
  assert.equal(ds(cwd, 'handoff').out, 'close: /dossier:close "<one line>"', sha)
})

test('two ci lines, only the older SHA on the base, give no build step and no stale ci line', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  const old = pushed(cwd)
  gh(['[{"databaseId":1,"name":"ci","status":"completed","conclusion":"failure","url":"https://x/1"}]'])
  assert.equal(ds(cwd, 'ci').code, 1)
  sh(cwd, 'git switch -q main && git merge -q --ff-only demo && git push -q origin main && git switch -q demo')
  sh(cwd, 'echo y > src/b.ts && git commit -qam "fix(b): one more" && git push -q origin demo')
  gh(['[{"databaseId":2,"name":"ci","status":"completed","conclusion":"success","url":"https://x/2"}]'])
  assert.equal(ds(cwd, 'ci').code, 0)
  sh(cwd, 'git switch -q main && git push -q origin --delete demo && git branch -D demo')
  ds(cwd, 'set', 'O3', 'done', 'approved')
  const out = ds(cwd, 'handoff').out
  assert.equal(out, 'close: /dossier:close "<one line>"', old)
})

test('a branch that the ship tool renamed is followed: the header takes the public name', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('branch: demo', 'branch: feat/cc-abc123-demo'))
  ds(cwd, 'new', 'other')
  assert.equal(ds(cwd, 'lint', '--dossier', 'demo').out, 'LINT: OK')
  assert.match(file(path), /^branch: feat\/cc-abc123-demo$/m, 'no branch yet: the header stays')
  sh(cwd, 'git switch -qc feat/cc-abc123-demo')
  assert.equal(ds(cwd, 'path').out, dirname(path))
  assert.match(file(path), /^branch: feat\/cc-abc123-demo$/m, 'the branch exists: the header stays')
  sh(cwd, 'git branch -m feat/cc-abc123-demo feat/demo')
  assert.equal(ds(cwd, 'path').out, dirname(path), 'two live dossiers, and the renamed one is still found by its branch')
  assert.match(file(path), /^branch: feat\/demo$/m)
  assert.match(file(join(dirname(path), 'worklog.md')), /branch feat\/cc-abc123-demo -> feat\/demo$/m)
})

test('ds ci waits for running runs, asks gh for the pushed commit, and names each failure', () => {
  const cwd = repo()
  built(cwd)
  const sha = pushed(cwd)
  const dir = gh([
    '[]',
    '[{"databaseId":1,"name":"lint","status":"in_progress","conclusion":"","url":"https://x/1"},{"databaseId":2,"name":"test","status":"queued","conclusion":"","url":"https://x/2"}]',
    '[{"databaseId":1,"name":"lint","status":"completed","conclusion":"skipped","url":"https://x/1"},{"databaseId":2,"name":"test","status":"completed","conclusion":"cancelled","url":"https://x/2"}]',
  ])
  process.env.DS_CI_APPEAR = '0.3'
  process.env.DS_CI_POLL = '0.05'
  const done = ds(cwd, 'ci')
  assert.equal(done.code, 1)
  assert.equal(done.err, 'ds ci: FAIL\ntest cancelled https://x/2')
  const calls = file(join(dir, 'calls')).trim().split('\n')
  assert.ok(calls.length > 4, 'a finished list is read again until the window ends')
  assert.deepEqual(calls.slice(0, 2), [
    'repo view acme/demo --json parent',
    `run list --repo acme/demo --commit ${sha} --json databaseId,name,status,conclusion,url,workflowName,event,createdAt`,
  ])
  assert.ok(
    calls.slice(1).every((call) => call.startsWith('run list --repo acme/demo ')),
    'a repository with no parent is the only one read',
  )
})

test('ds ci on a branch pushed to a fork waits for the runs of the parent repository too', () => {
  const cwd = repo()
  built(cwd)
  const sha = pushed(cwd)
  const done = '[{"databaseId":1,"name":"proof","status":"completed","conclusion":"success","url":"https://x/1"}]'
  const dir = gh([done], 0, [
    '[{"databaseId":7,"name":"build","status":"in_progress","conclusion":"","url":"https://u/7"}]',
    '[{"databaseId":7,"name":"build","status":"completed","conclusion":"failure","url":"https://u/7"}]',
  ])
  process.env.DS_CI_POLL = '0.05'
  const failed = ds(cwd, 'ci')
  assert.equal(failed.code, 1)
  assert.equal(failed.err, 'ds ci: FAIL\nbuild failure https://u/7')
  assert.ok(file(join(dir, 'calls')).includes(`run list --repo up/demo --commit ${sha} `))
  gh([done], 0, ['[{"databaseId":8,"name":"build","status":"completed","conclusion":"success","url":"https://u/8"}]'])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 2 runs for ${sha.slice(0, 7)}`)
  gh([done], 0, ['[]'])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`)
})

test('ds ci drops a cancelled run that the same workflow ran again, and no other cancelled run', () => {
  const cwd = repo()
  built(cwd)
  const sha = pushed(cwd)
  const one = (id: number, conclusion: string, createdAt: string, event = 'pull_request'): string =>
    `{"databaseId":${id},"name":"build","workflowName":"build","event":"${event}","status":"completed","conclusion":"${conclusion}","createdAt":"${createdAt}","url":"https://x/${id}"}`
  gh([`[${one(2, 'success', '2026-11-20T19:35:46Z')},${one(1, 'cancelled', '2026-11-20T19:35:45Z')}]`])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`)
  gh([`[${one(2, 'success', '2026-11-20T19:35:45Z')},${one(1, 'cancelled', '2026-11-20T19:35:46Z')}]`])
  assert.equal(ds(cwd, 'ci').err, 'ds ci: FAIL\nbuild cancelled https://x/1', 'the cancelled run is the newer one')
  gh([`[${one(2, 'success', '2026-11-20T19:35:46Z', 'push')},${one(1, 'cancelled', '2026-11-20T19:35:45Z')}]`])
  assert.equal(ds(cwd, 'ci').err, 'ds ci: FAIL\nbuild cancelled https://x/1', 'a run of another event is not a rerun')
  gh([`[${one(2, 'success', '2026-11-20T19:35:45Z')},${one(1, 'cancelled', '2026-11-20T19:35:45Z')}]`])
  assert.equal(ds(cwd, 'ci').out, `CI: OK, 1 runs for ${sha.slice(0, 7)}`, 'in the same second, the higher run id is the newer run')
  gh([`[${one(1, 'success', '2026-11-20T19:35:45Z')},${one(2, 'cancelled', '2026-11-20T19:35:45Z')}]`])
  assert.equal(ds(cwd, 'ci').err, 'ds ci: FAIL\nbuild cancelled https://x/2')
  gh([
    '[{"databaseId":2,"name":"a","status":"completed","conclusion":"success","url":"https://x/2"},{"databaseId":1,"name":"b","status":"completed","conclusion":"cancelled","url":"https://x/1"}]',
  ])
  assert.equal(ds(cwd, 'ci').err, 'ds ci: FAIL\nb cancelled https://x/1', 'runs with no workflow name are not reruns of each other')
  gh([`[${one(2, 'failure', '2026-11-20T19:35:46Z')},${one(1, 'cancelled', '2026-11-20T19:35:45Z')}]`])
  assert.equal(ds(cwd, 'ci').err, 'ds ci: FAIL\nbuild failure https://x/2')
})

test('ds ci names a run that waits for approval and exits 3, and reads output that is not JSON as a gh failure', () => {
  const cwd = repo()
  built(cwd)
  pushed(cwd)
  gh(['[{"databaseId":4,"name":"build","status":"completed","conclusion":"action_required","url":"https://x/4"}]'])
  const held = ds(cwd, 'ci')
  assert.equal(held.code, 3)
  assert.equal(held.err, 'ds ci: a run waits for approval; run ds ci again after the approval\nbuild https://x/4')
  gh([
    '[{"databaseId":4,"name":"build","status":"completed","conclusion":"action_required","url":"https://x/4"},{"databaseId":5,"name":"lint","status":"completed","conclusion":"failure","url":"https://x/5"}]',
  ])
  const both = ds(cwd, 'ci')
  assert.equal(both.code, 1)
  assert.equal(both.err, 'ds ci: FAIL\nlint failure https://x/5', 'a failure is reported before a run that waits')
  gh(['<html>'])
  const odd = ds(cwd, 'ci')
  assert.equal(odd.code, 2)
  assert.match(odd.err, /^ds ci: gh failed: /)
})

test('ds ci reports no run, a missing push, a gh failure and a run past the limit', () => {
  const cwd = repo()
  const path = built(cwd)
  review(cwd, path, 'PASS')
  ds(cwd, 'shape')
  assert.match(ds(cwd, 'ci').err, /demo is not pushed/)
  const sha = pushed(cwd)
  gh(['[]'])
  assert.equal(ds(cwd, 'ci').out, `CI: NONE, no run for ${sha.slice(0, 7)} after 0 s`)
  assert.match(ds(cwd, 'handoff').out, /close: \/dossier:close/)
  sh(cwd, 'echo y > src/b.ts && git commit -qam "fix(b): one more"')
  assert.match(ds(cwd, 'ci').err, /commits that are not pushed/)
  sh(cwd, 'git push -q origin demo')
  gh(['boom'], 1)
  const failed = ds(cwd, 'ci')
  assert.equal(failed.code, 2)
  assert.match(failed.err, /^ds ci: gh failed/)
  gh(['[{"databaseId":3,"name":"ci","status":"in_progress","conclusion":"","url":"https://x/3"}]'])
  process.env.DS_CI_LIMIT = '0'
  process.env.DS_NOW = '2026-11-14 09:15'
  review(cwd, path, 'PASS')
  const slow = ds(cwd, 'ci')
  assert.equal(slow.code, 3)
  assert.match(slow.err, /still running.*\nci https:\/\/x\/3$/)
  assert.match(ds(cwd, 'handoff').out, /\nnext: ds ci — started 2026-11-14 09:15 UTC; run it again if it stopped$/)
  assert.match(ds(cwd, 'turn').out, /\nturn: stop\ncard: \[H\] O3 Approve the PR\ncard: ds ci$/, 'TURN.md adds the URL of the exit 3')
  process.env.DS_CI_LIMIT = 'soon'
  gh(['[]'])
  assert.match(ds(cwd, 'ci').out, /^CI: NONE/, 'a bad number falls back to the default, not a loop')
})
