import assert from 'node:assert/strict'
import { appendFileSync, mkdirSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { reviewsFile } from '../engine/branch.ts'
import { ds, file, planned, PLAN, recordReview, repo, sh } from './kit.ts'

const show = (cwd: string, ...argv: string[]) => {
  const done = ds(cwd, 'show', ...argv, '--json')
  assert.equal(done.code, 0, done.err)
  return JSON.parse(done.out)
}
const home = (cwd: string): string => join(realpathSync(cwd), '.scratchpad/dossier')
const archived = (cwd: string, name: string, text: string): string => {
  const dir = join(home(cwd), '_archive', name)
  file(join(dir, 'DOSSIER.md'), text)
  return dir
}
const snapshot = (root: string): string[] =>
  readdirSync(root, { recursive: true, encoding: 'utf8' })
    .filter((path) => statSync(join(root, path)).isFile())
    .sort()
    .map((path) => `${path}\n${file(join(root, path))}`)

test('ds show: a new dossier prints its plan, with no result, review or worklog of a run', () => {
  const cwd = repo()
  const path = planned(cwd)
  assert.deepEqual(show(cwd, 'demo'), {
    slug: 'demo',
    name: '2026-11-14-demo',
    path: dirname(realpathSync(path)),
    archived: false,
    title: 'demo',
    header: { state: 'plan', branch: 'demo', base: 'main', pr: 'feat(b): add the b module', checked: '-', row: 'O100' },
    goal: '> "add b"',
    scope: '- in: src/b.ts\n- out: everything else',
    decisions: [{ n: 1, text: 'Name it b? — yes', date: '2026-11-14' }],
    confirmed: '"go"',
    checks: [
      { name: 'b-exists', command: 'test -f src/b.ts', expect: 0, guard: false, rows: ['O1'] },
      { name: 'c-exists', command: 'test -f lib/c.ts', expect: 0, guard: false, rows: ['O2'] },
      { name: 'a-kept', command: 'grep -q a src/a.ts', expect: 0, guard: true, rows: [] },
    ],
    badChecks: [],
    edges: [{ text: 'b exists already', refs: ['b-exists'] }],
    commits: [
      { subject: 'feat(b): add the b module', rows: ['O1'], paths: ['src/b.ts'] },
      { subject: 'feat(c): add the c module', rows: ['O2'], paths: ['lib/**'] },
    ],
    rows: [
      { id: 'O1', state: 'next', who: 'A', title: 'Add the b module', tail: '', note: 'Keep it short.' },
      { id: 'O2', state: 'next', who: 'A', title: 'Add the c module', tail: '' },
      { id: 'O3', state: 'wait', who: 'H', title: 'Approve the PR', tail: '' },
    ],
    badRows: [],
    reviews: [],
    worklog: [{ at: '2026-11-14 00:00', text: 'new demo branch demo row O100' }],
    sessions: [],
  })
})

test('ds show: the last result of each check with its time, the reviews of the branch, the sessions', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-one'
  const path = planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  ds(cwd, 'check', '--baseline')
  process.env.DS_NOW = '2026-11-15 10:00'
  assert.equal(ds(cwd, 'check').code, 1)
  sh(cwd, 'git checkout -qb demo')
  recordReview(cwd, 'CHANGES', { findings: '/tmp/f.md' })
  const passed = recordReview(cwd, 'PASS', { agent: 'whetstone:security-reviewer', time: '2026-11-16 09:00' })
  recordReview(cwd, 'PASS', { branch: 'another' })
  appendFileSync(reviewsFile(cwd), 'null\nnot json\n')
  file(join(dirname(path), 'worklog.md'), `${file(join(dirname(path), 'worklog.md'))}- a line with no time\n`)
  const out = show(cwd)
  assert.deepEqual(
    out.checks.map((c: { name: string; last: unknown; baseline: unknown }) => [c.name, c.last, c.baseline]),
    [
      ['b-exists', { ok: false, exit: 1, at: '2026-11-15 10:00' }, { ok: true, exit: 1, at: '2026-11-14 00:00' }],
      ['c-exists', { ok: false, exit: 1, at: '2026-11-15 10:00' }, { ok: true, exit: 1, at: '2026-11-14 00:00' }],
      ['a-kept', { ok: true, exit: 0, at: '2026-11-15 10:00' }, { ok: true, exit: 0, at: '2026-11-14 00:00' }],
    ],
  )
  assert.deepEqual(out.reviews, [
    { time: '2026-11-15 09:00', agent: 'reviewer', verdict: 'CHANGES', base: 'main', head: passed.head, findings: '/tmp/f.md' },
    { time: '2026-11-16 09:00', agent: 'security-reviewer', verdict: 'PASS', base: 'main', head: passed.head, findings: '' },
  ])
  assert.deepEqual(out.worklog.at(-1), { text: 'a line with no time' })
  assert.deepEqual(out.sessions, ['s-one'])
})

test('ds show: the live dossier wins a shared slug, a full name picks the archived one', () => {
  const cwd = repo()
  planned(cwd)
  archived(cwd, '2026-09-01-demo', '# demo\n\nstate: done\n')
  archived(cwd, '2026-10-01-old', '# first\n\nstate: done\n')
  archived(cwd, '2026-10-02-old', '# second\n\nstate: done\n')
  assert.deepEqual([show(cwd, 'demo').name, show(cwd, 'demo').archived], ['2026-11-14-demo', false])
  assert.deepEqual([show(cwd, '2026-09-01-demo').name, show(cwd, '2026-09-01-demo').archived], ['2026-09-01-demo', true])
  assert.equal(show(cwd, 'old').name, '2026-10-02-old', 'the newest of two archived dossiers')
  assert.equal(show(cwd, '--dossier', '2026-10-01-old').title, 'first')
  const missing = ds(cwd, 'show', 'nope', '--json')
  assert.deepEqual([missing.code, missing.err], [1, 'ds show: no dossier named nope'])
  assert.equal(ds(cwd, 'show', '../_archive', '--json').code, 1)
})

test('ds show: an old or out-of-shape dossier still prints', () => {
  const cwd = repo()
  const dir = archived(cwd, '2026-07-01-old', 'old words\n\n## §G — Goal\n\nSomething.\n')
  assert.deepEqual(show(cwd, 'old'), {
    slug: 'old',
    name: '2026-07-01-old',
    path: dir,
    archived: true,
    header: {},
    goal: '',
    scope: '',
    decisions: [],
    checks: [],
    badChecks: [],
    edges: [],
    commits: [],
    rows: [],
    badRows: [],
    reviews: [],
    worklog: [],
    sessions: [],
  })
  archived(
    cwd,
    '2026-07-02-odd',
    '# odd\n\n## Decisions\n\n1. A - B — yes — and · no more · 2026-07-02\n2. Still open — ?\nconfirmed: \n\n## Checks\n\n| name | command | expect | guard | rows |\n|---|---|---|---|---|\n| x | no ticks | 0 | no | |\n\n## Rows\n\n- O7 done A Built · abc\n- O8 drop A Cut · no gain\n- O9 soon A Later\n',
  )
  const odd = show(cwd, 'odd')
  assert.deepEqual(odd.decisions, [
    { n: 1, text: 'A - B — yes — and · no more', date: '2026-07-02' },
    { n: 2, text: 'Still open — ?' },
  ])
  assert.equal('confirmed' in odd, false)
  assert.deepEqual(odd.checks, [])
  assert.equal(odd.badChecks.length, 1)
  assert.deepEqual(
    odd.rows.map((r: { id: string; state: string }) => [r.id, r.state]),
    [
      ['O7', 'done'],
      ['O8', 'drop'],
    ],
  )
  assert.deepEqual(
    odd.badRows.map((b: { text: string }) => b.text),
    ['- O9 soon A Later'],
  )
})

test('ds show: run outside the code repo, it prints no review', () => {
  const cwd = repo()
  planned(cwd)
  sh(cwd, 'git checkout -qb demo')
  recordReview(cwd, 'PASS')
  const other = repo()
  process.env.DS_ROOT = cwd
  assert.deepEqual(show(other, 'demo').reviews, [])
  const outside = join(dirname(other), 'outside')
  mkdirSync(outside)
  assert.deepEqual(show(outside, 'demo').reviews, [])
  delete process.env.DS_ROOT
})

test('ds show: writes no file and moves no pin, also after a ship rename', () => {
  const cwd = repo()
  const path = planned(cwd)
  ds(cwd, 'new', 'other')
  file(path, PLAN.replace('branch: demo', 'branch: feat/cc-abc123-demo'))
  sh(cwd, 'git checkout -qb feat/cc-abc123-demo && git branch -m feat/demo')
  const state = process.env.DS_STATE_DIR ?? ''
  const before = [snapshot(home(cwd)), snapshot(state), file(join(cwd, '.scratchpad/OPEN-WORK.md'))]
  process.env.CLAUDE_CODE_SESSION_ID = 's-two'
  assert.equal(show(cwd).slug, 'demo', 'the dossier of the branch')
  show(cwd, 'other')
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.deepEqual([snapshot(home(cwd)), snapshot(state), file(join(cwd, '.scratchpad/OPEN-WORK.md'))], before)
})
