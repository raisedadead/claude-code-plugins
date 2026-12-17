import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { ds, file, planned, recordReview, repo, sh } from './kit.ts'

test('after a recorded review, the next pack shows only the new change', () => {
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
  assert.doesNotMatch(next, /\+one/)
  assert.match(file(ds(cwd, 'pack', 'review', '--base', 'main', '--full').out), /\+one/)
  const findings = join(cwd, '.scratchpad/r.md')
  file(findings, 'src/two.ts:1: major: it breaks. Fix.\nVERDICT: CHANGES\n')
  assert.equal(ds(cwd, 'record', 'review', findings).code, 1)
})

test('a pack for another review agent starts from the last record of that agent', () => {
  const cwd = repo()
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one"')
  recordReview(cwd, 'PASS', { agent: 'reviewer' })
  assert.match(file(ds(cwd, 'pack', 'review', '--base', 'main').out), /\+one/, 'the same tree gets a full review')
  recordReview(cwd, 'PASS', { agent: 'security-reviewer' })
  sh(cwd, 'echo two > src/two.ts && git add . && git commit -qm "feat: two"')
  const next = file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', 'security-reviewer').out)
  assert.match(next, /\+two/)
  assert.doesNotMatch(next, /\+one/)
  recordReview(cwd, 'PASS', { agent: 'security-reviewer' })
  assert.match(file(ds(cwd, 'pack', 'review', '--base', 'main').out), /\+two/, 'the reviewer has not seen it')
})

test('a record from a whetstone helper counts for its role, and one from another plugin does not', () => {
  const cwd = repo()
  sh(cwd, 'git switch -qc topic && echo one > src/one.ts && git add . && git commit -qm "feat: one"')
  recordReview(cwd, 'PASS', { agent: 'other:reviewer' })
  sh(cwd, 'echo two > src/two.ts && git add . && git commit -qm "feat: two"')
  assert.match(file(ds(cwd, 'pack', 'review', '--base', 'main').out), /\+one/)
  recordReview(cwd, 'PASS', { agent: 'whetstone:reviewer' })
  recordReview(cwd, 'PASS', { agent: 'whetstone:security-reviewer' })
  sh(cwd, 'echo three > src/three.ts && git add . && git commit -qm "feat: three"')
  assert.doesNotMatch(file(ds(cwd, 'pack', 'review', '--base', 'main').out), /\+one/)
  assert.doesNotMatch(file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', 'security-reviewer').out), /\+one/)
  assert.doesNotMatch(file(ds(cwd, 'pack', 'review', '--base', 'main', '--agent', 'whetstone:security-reviewer').out), /\+one/)
})

test('a stale or foreign REVIEWED target cannot advance the dossier; a matching short head can', () => {
  const cwd = repo()
  const path = planned(cwd)
  sh(cwd, 'git switch -qc demo')
  const findings = join(dirname(path), 'review.md')
  const previous = sh(cwd, 'git rev-parse HEAD')
  sh(cwd, 'echo two > src/two.ts && git add . && git commit -qm "feat: two"')
  const current = sh(cwd, 'git rev-parse --short HEAD')
  for (const target of [`${cwd} demo main..${previous}`, `${cwd} other main..${current}`, `${dirname(cwd)} demo main..${current}`]) {
    file(findings, `REVIEWED: ${target}\nVERDICT: PASS\n`)
    assert.match(ds(cwd, 'record', 'review', findings).err, /get a fresh review/)
    assert.match(file(path), /^state: plan$/m)
  }
  file(findings, `REVIEWED: ${dirname(cwd)} other main..${previous}\nREVIEWED: ${cwd} demo main..${current}\nVERDICT: PASS\n`)
  assert.equal(ds(cwd, 'record', 'review', findings).code, 0)
  assert.match(file(path), /^state: ship$/m)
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
  assert.equal(review('VERDICT: PASS\n').code, 0, 'a clean review')
  assert.match(review('src/a.ts:1: major: it breaks. Fix.\n').err, /no line VERDICT/)
})
