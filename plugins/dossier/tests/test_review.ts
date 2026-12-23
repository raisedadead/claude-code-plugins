import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { COMMANDS } from '../cli/dispatch.ts'
import { checkedPlan, ds, file, planned, recordReview, repo, sh } from './kit.ts'

function otherRepo(home: string, name = 'lib'): string {
  const lib = join(dirname(home), name)
  mkdirSync(lib)
  sh(lib, 'git init -q -b main && git commit -qm "chore: init" --allow-empty && git switch -qc demo')
  sh(lib, 'echo one > one.ts && git add . && git commit -qm "feat: one"')
  return lib
}

test('a recorded review does not narrow the next pack', () => {
  const cwd = repo()
  const empty = ds(cwd, 'pack', 'review', '--base', 'main')
  assert.equal(empty.code, 1)
  assert.match(empty.err, /main has no commit past main\. Run ds pack review in the worktree of the branch/)
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one"')
  const pack = ds(cwd, 'pack', 'review', '--base', 'main').out
  assert.match(file(pack), /\+one/)
  const named = (agent: string): string =>
    `\nWrite your findings to this file: ${join(dirname(pack), `${agent}-${sh(cwd, 'git rev-parse --short=7 HEAD')}.md`)}\n`
  assert.ok(file(pack).includes(named('reviewer')))
  assert.ok(file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', 'whetstone:security-reviewer').out).includes(named('security-reviewer')))
  assert.ok(
    file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', 'other:reviewer').out).includes(named('other-reviewer')),
    'another plugin keeps its own file',
  )
  assert.ok(file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', '../../x').out).includes(named('------x')), 'an agent name adds no path part')
  const RIG_REVIEWED = /^[ \t*_>`-]*REVIEWED:[ \t]*(\/.*?)[ \t]+(\S+)[ \t]+(\S+?)\.\.(\S+?)[ \t`*_]*$/gm
  const [line = []] = [...file(pack).matchAll(RIG_REVIEWED)]
  assert.deepEqual(line.slice(1), [sh(cwd, 'git rev-parse --show-toplevel'), 'topic', 'main', sh(cwd, 'git rev-parse HEAD')])
  recordReview(cwd, 'PASS')
  sh(cwd, 'echo two > src/two.ts && git add . && git commit -qm "feat: two"')
  const next = file(ds(cwd, 'pack', 'review', '--base', 'main').out)
  assert.match(next, /\+two/)
  assert.match(next, /\+one/, 'a recorded review does not narrow the diff')
  assert.match(next, /## Diff from main/)
  const findings = join(cwd, '.scratchpad/r.md')
  file(findings, 'src/two.ts:1: major: it breaks. Fix.\nVERDICT: CHANGES\n')
  const changes = ds(cwd, 'record', 'review', findings)
  assert.equal(changes.code, 1)
  assert.match(changes.err, /fix each accepted finding with a fixup! commit/)
})

test('a pack for any review agent holds the diff from the merge base, whatever reviews.jsonl records', () => {
  const cwd = repo()
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one"')

  for (const agent of ['reviewer', 'security-reviewer', 'whetstone:reviewer', 'other:reviewer']) recordReview(cwd, 'PASS', { agent })
  assert.match(file(ds(cwd, 'pack', 'review', '--base', 'main').out), /\+one/, 'the same tree gets a full review')
  sh(cwd, 'echo two > src/two.ts && git add . && git commit -qm "feat: two"')

  for (const agent of ['reviewer', 'security-reviewer', 'whetstone:security-reviewer', 'other:reviewer']) {
    const pack = file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', agent).out)
    assert.match(pack, /\+one/)
    assert.match(pack, /\+two/)
  }
})

test('a pack names the branch and the head SHA, so the reviewer can compute the diff itself', () => {
  const cwd = repo()
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one"')
  recordReview(cwd, 'PASS')
  const pack = file(ds(cwd, 'pack', 'review', '--base', 'main').out)
  const head = sh(cwd, 'git rev-parse HEAD')
  assert.match(pack, new RegExp(`diff main\\.\\.\\.${head}`))
  assert.ok(pack.includes(`git diff --no-ext-diff --no-textconv ${sh(cwd, 'git merge-base main HEAD')}..${head}\n`))
})

test('pack review refuses a detached HEAD, whose REVIEWED line would name no branch', () => {
  const cwd = repo()
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one" && git switch -q --detach')
  const refused = ds(cwd, 'pack', 'review', '--base', 'main')
  assert.equal(refused.code, 1)
  assert.match(refused.err, /HEAD is detached: run git switch <branch>, then ds pack review/)
  sh(cwd, 'git switch -q topic')
  assert.equal(ds(cwd, 'pack', 'review', '--base', 'main').code, 0)
})

test('record: a file with two REVIEWED lines takes the one final VERDICT, CHANGES when either repo has a major', () => {
  const cwd = repo()
  const path = planned(cwd)
  sh(cwd, 'git switch -qc demo')
  const findings = join(dirname(path), 'reviewer-two.md')
  const reviewed = 'REVIEWED: /r1 feat main..abc1234\nREVIEWED: /r2 feat main..def5678\n'
  const review = (text: string) => (file(findings, text), ds(cwd, 'record', 'review', findings))
  assert.equal(review(`/r1/a.ts:1: major: it breaks. Fix.\n${reviewed}VERDICT: CHANGES\n`).code, 1, 'a major in the first repo')
  assert.equal(review(`/r2/a.ts:1: major: it breaks. Fix.\n${reviewed}VERDICT: CHANGES\n`).code, 1, 'a major in the second repo')
  assert.equal(review(`/r1/a.ts:1: major: it breaks. Fix.\n${reviewed}VERDICT: PASS\n`).code, 2, 'a final PASS over a major')
  assert.equal(review(`/r1/a.ts:1: minor: a nit. Fix.\n${reviewed}VERDICT: PASS\n`).code, 0)
})

test('a PASS that names this worktree needs a commit with the tree of HEAD; CHANGES and other worktrees need none', () => {
  const cwd = repo()
  const path = planned(cwd)
  sh(cwd, 'git switch -qc demo')
  const findings = join(dirname(path), 'review.md')
  const previous = sh(cwd, 'git rev-parse HEAD')
  sh(cwd, 'echo two > src/two.ts && git add . && git commit -qm "feat: two"')
  const current = sh(cwd, 'git rev-parse --short HEAD')
  const foreign = `REVIEWED: ${dirname(cwd)} other main..${previous}\n`
  const review = (text: string) => (file(findings, text), ds(cwd, 'record', 'review', findings))
  for (const sha of [previous, 'abc1234abc1234', 'HEAD']) {
    assert.match(review(`${foreign}REVIEWED: ${cwd} demo main..${sha}\nVERDICT: PASS\n`).err, /get a fresh review/)
    assert.match(file(path), /^state: plan$/m)
  }
  const stale = `REVIEWED: ${cwd} demo main..${previous}\n`
  assert.match(review(`src/two.ts:1: major: it breaks. Fix.\n${stale}VERDICT: CHANGES\n`).err, /REVIEW: CHANGES/)
  assert.match(file(join(dirname(path), 'worklog.md')), /record review CHANGES /)
  sh(cwd, 'git commit -q --amend -m "feat: two, shaped"')
  for (const lines of [foreign, `${stale}REVIEWED: ${cwd} demo main..${current}\n`]) {
    file(path, file(path).replace(/^state: ship$/m, 'state: plan'))
    assert.equal(review(`${lines}VERDICT: PASS\n`).code, 0)
    assert.match(file(path), /^state: ship$/m)
  }
})

test("record review refuses a PASS for a branch that is not the dossier's", () => {
  const cwd = repo()
  const path = planned(cwd)
  const findings = join(dirname(path), 'review.md')
  const worklog = join(dirname(path), 'worklog.md')
  sh(cwd, 'git switch -qc other && echo one > src/one.ts && git add . && git commit -qm "feat: one"')
  const head = sh(cwd, 'git rev-parse HEAD')
  const review = (text: string) => (file(findings, text), ds(cwd, 'record', 'review', findings))
  const named = (branch: string) => `REVIEWED: ${cwd} ${branch} main..${head}\nVERDICT: PASS\n`
  const refused = review(named('other'))
  assert.equal(refused.code, 1)
  assert.match(refused.err, /PASS is for other, not for demo/)
  assert.match(file(path), /^state: plan$/m)
  assert.doesNotMatch(existsSync(worklog) ? file(worklog) : '', /record review PASS/)
  assert.equal(review('VERDICT: PASS\n').code, 1, 'no REVIEWED line: the current branch counts')
  assert.equal(
    review(`REVIEWED: ${dirname(cwd)} demo main..${head}\nVERDICT: PASS\n`).code,
    1,
    'a line of another worktree does not make the branch the dossier',
  )
  assert.equal(review(named('demo')).code, 0, 'the lines of this worktree name the dossier branch')
  assert.match(file(path), /^state: ship$/m)
  file(path, file(path).replace(/^state: ship$/m, 'state: plan'))
  assert.equal(review(named('demo-lane-2')).code, 0, 'a lane of the dossier branch')
  file(
    path,
    file(path)
      .replace(/^branch: demo$/m, 'branch: fix/topic')
      .replace(/^state: ship$/m, 'state: plan'),
  )
  assert.equal(review(named('fix/cc-abc123-topic')).code, 0, 'the name from before the ship rename')
  assert.equal(review(named('fix/other-topic')).code, 1)
})

test('a PASS for the branch in another repo, recorded from the ledger, names the route and the route works', () => {
  const cwd = repo()
  const path = planned(cwd)
  const lib = otherRepo(cwd)
  const findings = join(dirname(path), 'review.md')
  file(findings, `REVIEWED: ${lib} demo main..${sh(lib, 'git rev-parse HEAD')}\nVERDICT: PASS\n`)
  const refused = ds(cwd, 'record', 'review', findings)
  assert.equal(refused.code, 1)
  assert.match(refused.err, /PASS is for main, not for demo or a lane of it/)
  const root = sh(cwd, 'git rev-parse --show-toplevel')
  const route = `cd '${lib}' && DS_ROOT='${root}' ds record review '${findings}' --dossier demo`
  assert.ok(refused.err.includes(route), refused.err)
  assert.match(file(path), /^state: plan$/m)
  process.env.DS_ROOT = root
  try {
    const done = ds(lib, 'record', 'review', findings, '--dossier', 'demo')
    assert.equal(done.code, 0, done.err)
    assert.match(file(path), /^state: ship$/m)
  } finally {
    delete process.env.DS_ROOT
  }
})

test('a refused PASS names no route when no other repo reviewed the dossier branch', () => {
  const cwd = repo()
  const path = planned(cwd)
  const lib = otherRepo(cwd)
  const findings = join(dirname(path), 'review.md')
  const head = sh(lib, 'git rev-parse HEAD')
  for (const line of [`${lib} topic`, `${dirname(cwd)} demo`, `${lib}-gone demo`]) {
    file(findings, `REVIEWED: ${line} main..${head}\nVERDICT: PASS\n`)
    const refused = ds(cwd, 'record', 'review', findings)
    assert.equal(refused.code, 1)
    assert.doesNotMatch(refused.err, /DS_ROOT/, line)
  }
})

test('record review with several live dossiers and none picked names them, not DS_ROOT', () => {
  const cwd = repo()
  const path = planned(cwd)
  assert.equal(ds(cwd, 'new', 'other').code, 0)
  const findings = join(dirname(path), 'review.md')
  const note = /several dossiers are live, nothing logged: run this again with --dossier <slug>, one of demo, other/
  file(findings, 'VERDICT: PASS\n')
  const passed = ds(cwd, 'record', 'review', findings)
  assert.equal(passed.code, 0, passed.err)
  assert.match(passed.out, /^REVIEW: PASS/)
  assert.match(passed.out, note)
  assert.doesNotMatch(passed.out, /DS_ROOT/)
  file(findings, 'one.ts:1: major: it breaks. Fix.\nVERDICT: CHANGES\n')
  const changes = ds(cwd, 'record', 'review', findings)
  assert.equal(changes.code, 1)
  assert.match(changes.err, note)
  assert.doesNotMatch(changes.err, /DS_ROOT/)
})

test("a PASS refused in the branch's repo, over its unrelated dossier, says to set DS_ROOT", () => {
  const cwd = repo()
  const path = planned(cwd)
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one"')
  const findings = join(dirname(path), 'review.md')
  file(findings, `REVIEWED: ${cwd} topic main..${sh(cwd, 'git rev-parse HEAD')}\nVERDICT: PASS\n`)
  const refused = ds(cwd, 'record', 'review', findings)
  assert.equal(refused.code, 1)
  assert.match(refused.err, /PASS is for topic, not for demo or a lane of it/)
  assert.match(refused.err, /ledger of another repo, run this again with DS_ROOT set to the main checkout of that repo/)
})

test('the printed route keeps each path as one shell word', () => {
  const cwd = repo()
  const path = planned(cwd)
  const lib = otherRepo(cwd, "lib it's $(touch expanded) `x` $HOME")
  const findings = join(dirname(path), "review it's.md")
  file(findings, `REVIEWED: ${lib} demo main..${sh(lib, 'git rev-parse HEAD')}\nVERDICT: PASS\n`)
  const [, route = ''] = ds(cwd, 'record', 'review', findings).err.split('record it there: ')
  const root = sh(cwd, 'git rev-parse --show-toplevel')
  const ran = sh(cwd, `ds() { printf '%s\\n' "$(pwd -P)" "$DS_ROOT" "$@"; }\n${route}`)
  assert.deepEqual(ran.split('\n'), [sh(lib, 'pwd -P'), root, 'record', 'review', findings, '--dossier', 'demo'])
  assert.equal(existsSync(join(lib, 'expanded')), false)
})

test('record review with no dossier for the branch says that nothing was logged and how to log it', () => {
  const cwd = repo()
  planned(cwd)
  const lib = otherRepo(cwd)
  const findings = join(dirname(lib), 'review.md')
  file(findings, `REVIEWED: ${lib} demo main..${sh(lib, 'git rev-parse HEAD')}\nVERDICT: PASS\n`)
  const note = /no dossier found for this branch, nothing logged.*DS_ROOT/
  const passed = ds(lib, 'record', 'review', findings)
  assert.equal(passed.code, 0, passed.err)
  assert.match(passed.out, /^REVIEW: PASS/)
  assert.match(passed.out, note)
  file(findings, 'one.ts:1: major: it breaks. Fix.\nVERDICT: CHANGES\n')
  const changes = ds(lib, 'record', 'review', findings)
  assert.equal(changes.code, 1)
  assert.match(changes.err, note)
})

function withFixup(cwd: string): { path: string; state: () => string[] } {
  const path = checkedPlan(cwd)
  sh(cwd, 'git switch -qc demo')
  for (const [name, subject] of [
    ['b', 'feat(b): add the b module'],
    ['c', 'feat(c): add the c module'],
    ['d', 'fixup! feat(b): add the b module'],
  ]) {
    sh(cwd, `echo ${name} > src/${name}.ts && git add . && git commit -qm "${subject}"`)
  }
  return { path, state: () => [sh(cwd, 'git rev-parse HEAD'), file(path), file(join(dirname(path), 'worklog.md'))] }
}

test('shape --help folds nothing; shape without the flag folds', () => {
  const cwd = repo()
  const { state } = withFixup(cwd)
  const before = state()
  for (const flag of ['--help', '-h']) {
    const asked = ds(cwd, 'shape', flag)
    assert.deepEqual([asked.code, asked.out], [0, `usage: ds ${COMMANDS.shape?.usage}`], asked.err)
    assert.deepEqual(state(), before, flag)
  }
  assert.equal(ds(cwd, 'shape').out, 'SHAPE: OK, 2 commits')
})

test('--help and -h on every command print its usage and change nothing', () => {
  const cwd = repo()
  const { state } = withFixup(cwd)
  const before = state()
  for (const flag of ['--help', '-h']) {
    for (const [name, command] of Object.entries(COMMANDS)) {
      const asked = ds(cwd, ...name.split(' '), flag)
      assert.deepEqual([asked.code, asked.out], [0, `usage: ds ${command.usage}`], `${name} ${flag}: ${asked.err}`)
      assert.deepEqual(state(), before, `${name} ${flag}`)
    }
  }
})

test('help lists every command and an unknown command fails', () => {
  assert.match(ds('/', 'help').out, /ds record review <findings>/)
  assert.equal(ds('/', 'nope').code, 2)
  assert.match(ds('/', 'add', '--who').err, /--who needs a value/)
})

test('ds record review writes no review record; it sets state ship and logs', () => {
  const cwd = repo()
  const path = planned(cwd)
  sh(cwd, 'git switch -q demo || git switch -qc demo')
  const findings = join(dirname(path), 'review.md')
  file(findings, 'VERDICT: PASS\n')
  const done = ds(cwd, 'record', 'review', findings)
  assert.equal(done.code, 0, done.err)
  assert.match(done.out, /^REVIEW: PASS; state is ship/)
  assert.equal(existsSync(join(cwd, '.git/reviews.jsonl')), false)
  assert.match(file(path), /^state: ship$/m)
  assert.match(file(join(dirname(path), 'worklog.md')), /record review PASS [0-9a-f]{12} /)
})

test('record: the verdict comes from the finding severities, and a written verdict that disagrees exits 2', () => {
  const cwd = repo()
  const path = planned(cwd)
  const dir = dirname(path)
  ds(cwd, 'check', '--baseline')
  ds(cwd, 'pack', 'plan')
  const check = join(dir, 'plan-check-1.md')
  const plan = (text: string) => (file(check, text), ds(cwd, 'record', 'plan', check))
  const only = plan('Checks: note: a follow-up. Fix.\nVERDICT: CHANGES\n')
  assert.equal(only.code, 2, 'notes only cannot be CHANGES')
  assert.match(only.err, /says VERDICT: CHANGES, but its finding lines say PASS .*resume the same agent once/i)
  assert.equal(plan('The plan has faults.\nVERDICT: CHANGES\n').code, 2, 'CHANGES with no finding line')
  assert.equal(plan('Checks: block: broken. Fix.\nVERDICT: PASS\n').code, 2)
  assert.equal(plan('Checks: note: a follow-up. Fix.\nVERDICT: PASS\n').code, 0)
  sh(cwd, 'git switch -q demo || git switch -qc demo')
  const findings = join(dir, 'reviewer-x.md')
  const review = (text: string) => (file(findings, text), ds(cwd, 'record', 'review', findings))
  const hidden = review('src/a.ts:1: major: it breaks. Fix.\nREVIEWED: /r demo main..abc1234\nVERDICT: PASS\n')
  assert.equal(hidden.code, 2)
  assert.match(hidden.err, /says VERDICT: PASS, but its finding lines say CHANGES \(1 blocker or major line\)/)
  assert.equal(review('src/a.ts:1: minor: a nit. Fix.\nVERDICT: CHANGES\n').code, 2)
  assert.equal(review('src/a.ts:1: blocker: it breaks. Fix.\nVERDICT: CHANGES\n').code, 1)
  assert.equal(review('src/a.ts:3: minor: the major: path is slow. Fix.\nVERDICT: PASS\n').code, 0, 'the first label counts')
  assert.equal(review('src/a.ts:3: note: an old gap.\nREVIEW: 1 findings (1 note)\nVERDICT: PASS\n').code, 0, 'an old count line is ignored')
  assert.equal(review('src/a.ts:3: note: an old gap.\nVERDICT: CHANGES\n').code, 2, 'a note from an older reviewer still parses')
  assert.equal(review('VERDICT: PASS\n').code, 0, 'a clean review')
  assert.match(review('src/a.ts:1: major: it breaks. Fix.\n').err, /no line VERDICT/)
})
