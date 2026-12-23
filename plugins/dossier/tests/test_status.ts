import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'vitest'
import { checkedPlan, ds, file, planned, repo, sh } from './kit.ts'

const WAITS = `- O1 done A Add the b module · 1111111
- O2 done A Add the c module · 2222222
- O3 wait H Approve the PR
- O4 wait H Hold it · paused: after the release
- O5 next H Decide the name
- O6 now H Read the spend
- O7 next H Sign off · after O9
`

test('one waits-on-you rule: handoff, next, status and triage name the same rows', () => {
  const cwd = repo()
  const path = checkedPlan(cwd)
  file(path, file(path).replace(/^- O1 next A[\s\S]*?(?=\n## Notes)/m, WAITS))
  ds(cwd, 'log', 'subtract: nothing to cut; took none')
  const want = ['O3', 'O5', 'O6']
  const handoff = ds(cwd, 'handoff').out.split('\n')
  assert.deepEqual(
    handoff.filter((line) => line.startsWith('operator: ')).map((line) => line.split(' ')[1]),
    want,
  )
  assert.equal(ds(cwd, 'anchors').code, 0)
  const next = ds(cwd, 'next')
  assert.equal(next.code, 3)
  assert.deepEqual(
    (next.err.split('waits on the operator:\n')[1] ?? '')
      .split('waits on other tasks:')[0]!
      .split('\n')
      .filter((line) => line.startsWith('- O'))
      .map((line) => line.split(' ')[1]),
    want,
  )
  assert.match(ds(cwd, 'status').out, / · \[H\] 3$/)
  const wait = JSON.parse(ds(cwd, 'triage', '--json').out).wait as { id: string; where: string }[]
  assert.deepEqual(
    wait.filter((flag) => flag.where === 'demo').map((flag) => flag.id),
    want,
  )
})

function snapshot(dir: string): string {
  const out: string[] = []
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else out.push(`${path} ${statSync(path).mtimeMs} ${readFileSync(path, 'utf8')}`)
    }
  }
  walk(dir)
  return out.join('\n')
}

test('status prints nothing when no dossier is live', () => {
  const cwd = repo()
  assert.deepEqual(ds(cwd, 'status'), { code: 0, out: '', err: '' })
})

const DEMO = 'demo · plan · 0/3 · next O1 · [H] 1'
const used = (cwd: string, session: string): string =>
  (JSON.parse(ds(cwd, 'rows', '--json', '--session', session).out).dossiers as { slug: string; pinned: boolean }[])
    .filter((d) => d.pinned)
    .map((d) => d.slug)
    .join('\n')

test('status prints the stage, the count of done rows, the next agent row and the count of rows that wait on the operator', () => {
  const cwd = repo()
  const path = planned(cwd)
  assert.equal(ds(cwd, 'status').out, DEMO)
  file(path, file(path).replace('- O1 next A', '- O1 done A'))
  assert.equal(ds(cwd, 'status').out, 'demo · plan · 1/3 · next O2 · [H] 1')
  file(path, file(path).replace('- O3 wait H', '- O3 next H'))
  assert.equal(ds(cwd, 'status').out, 'demo · plan · 1/3 · next O2 · [H] 1', 'an operator row that is next waits on the operator')
  file(path, file(path).replace('- O1 done A', '- O1 next A').replace('- O2 next A', '- O2 now A'))
  assert.equal(ds(cwd, 'status').out, 'demo · plan · 0/3 · next O2 · [H] 1', 'a row in now comes before an earlier row in next')
  file(path, file(path).replace('- O1 next A', '- O1 later A'))
  assert.equal(ds(cwd, 'status').out, 'demo · plan · 0/2 · next O2 · [H] 1', 'a later row is not counted')
  file(path, file(path).replace('- O1 later A', '- O1 done A').replace('- O2 now A', '- O2 next A').replace('- O3 next H', '- O3 wait H'))
  file(path, file(path).replace('- O2 next A', '- O2 drop A').replace('- O3 wait H', '- O3 done H'))
  assert.equal(ds(cwd, 'status').out, 'demo · plan · 2/2')
  file(path, file(path).replace(/^- O\d+ .*\n/gm, ''))
  assert.equal(ds(cwd, 'status').out, 'demo · plan · no tasks')
})

test('status with no session puts the dossier of the current branch alone, and lists each live dossier on any other branch', () => {
  const cwd = repo()
  const path = planned(cwd)
  ds(cwd, 'new', 'other')
  assert.equal(ds(cwd, 'status').out, `${DEMO}\nother · plan · no tasks`)
  sh(cwd, 'git checkout -q -b demo')
  assert.equal(ds(cwd, 'status').out, DEMO)
  sh(cwd, 'git checkout -q -b demo-lane-2')
  assert.equal(ds(cwd, 'status').out, DEMO, 'a lane branch')
  file(path, file(path).replace('branch: demo', 'branch: feat/cc-abc123-demo'))
  assert.match(ds(cwd, 'status').out, /\nother · plan/, 'a branch that names no dossier')
  sh(cwd, 'git checkout -q -b feat/demo')
  assert.equal(ds(cwd, 'status').out, DEMO, 'the name that a ship gave the branch')
})

test('rows --session pins the dossier that session works on, and none for a session that worked on none', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-one'
  const path = planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  const other = ds(cwd, 'new', 'other').out
  sh(cwd, 'git checkout -q -b demo')
  assert.equal(used(cwd, 's-one'), 'demo', 'ds new pins the session')
  assert.equal(used(cwd, 's-two'), '', 'a session that worked on no dossier, also on the branch of one')
  process.env.CLAUDE_CODE_SESSION_ID = 's-two'
  ds(cwd, 'lint', '--dossier', 'other')
  assert.equal(used(cwd, 's-two'), '', 'a read pins nothing')
  ds(cwd, 'next', '--dossier', 'other')
  ds(cwd, 'next', '--dossier', 'other')
  assert.equal(used(cwd, 's-two'), 'other', 'a build command pins the session')
  assert.equal(file(join(dirname(other), '.sessions')), 's-two\n', 'two pins give one line')
  assert.equal(ds(cwd, 'set', 'O3', 'done', 'approved').code, 0)
  assert.equal(used(cwd, 's-two'), 'demo', 'ds set on a row of another dossier moves the pin to it')
  assert.equal(file(join(dirname(path), '.sessions')), 's-one\ns-two\n')
  delete process.env.CLAUDE_CODE_SESSION_ID
})

test('a review pack links the session only to a dossier it names or whose branch is checked out', () => {
  const cwd = repo()
  planned(cwd)
  sh(cwd, 'git checkout -q -b unrelated')
  process.env.CLAUDE_CODE_SESSION_ID = 's-three'
  ds(cwd, 'pack', 'review')
  assert.equal(used(cwd, 's-three'), '', 'the only live dossier is not linked to unrelated work')
  ds(cwd, 'pack', 'review', '--dossier', 'demo')
  assert.equal(used(cwd, 's-three'), 'demo', 'a pack that names the dossier')
  process.env.CLAUDE_CODE_SESSION_ID = 's-four'
  process.env.DS_DOSSIER = 'demo'
  ds(cwd, 'pack', 'review')
  delete process.env.DS_DOSSIER
  assert.equal(used(cwd, 's-four'), 'demo', 'a pack with DS_DOSSIER')
  process.env.CLAUDE_CODE_SESSION_ID = 's-five'
  sh(cwd, 'git checkout -q -b demo')
  ds(cwd, 'pack', 'review')
  assert.equal(used(cwd, 's-five'), 'demo', 'a pack on the branch of the dossier')
  process.env.CLAUDE_CODE_SESSION_ID = 's-six'
  sh(cwd, 'git checkout -q -b demo-lane-2')
  ds(cwd, 'pack', 'review')
  assert.equal(used(cwd, 's-six'), 'demo', 'a pack on a lane branch of the dossier')
  delete process.env.CLAUDE_CODE_SESSION_ID
})

test('triage links no session to the dossiers it lists', () => {
  const cwd = repo()
  planned(cwd)
  process.env.CLAUDE_CODE_SESSION_ID = 's-seven'
  assert.equal(ds(cwd, 'triage', '--start').code, 0)
  assert.equal(ds(cwd, 'triage').code, 0)
  assert.equal(used(cwd, 's-seven'), '')
  delete process.env.CLAUDE_CODE_SESSION_ID
})

test('status writes no file, also for a branch that a ship renamed', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('branch: demo', 'branch: feat/cc-abc123-demo'))
  sh(cwd, 'git branch feat/cc-abc123-demo && git branch -m feat/cc-abc123-demo feat/demo')
  const scratch = join(dirname(dirname(dirname(path))))
  const before = [snapshot(scratch), snapshot(process.env.DS_STATE_DIR ?? ''), sh(cwd, 'git status --porcelain --ignored')]
  assert.equal(ds(cwd, 'status').code, 0)
  assert.deepEqual([snapshot(scratch), snapshot(process.env.DS_STATE_DIR ?? ''), sh(cwd, 'git status --porcelain --ignored')], before)
  assert.match(ds(cwd, 'path').out, /demo$/)
  assert.notDeepEqual(snapshot(scratch), before[0], 'ds path follows the rename, so the fixture does reach the write')
})

function otherRepo(branch: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'ds-other-')), 'repo')
  mkdirSync(dir, { recursive: true })
  sh(dir, `git init -q -b main && git commit -q --allow-empty -m "chore: init" && git switch -q -c ${branch}`)
  return dir
}

test('status and triage in the repo that holds the branch find a dossier kept in another ledger', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  const other = otherRepo('demo')
  assert.match(ds(other, 'status').out, /^demo · plan · 0\/3 · next O1 · \[H\] 1$/)
  assert.match(ds(other, 'triage').out, /Waits on the operator:\n- O3 Approve the PR \(repo\/demo;/)
  assert.match(ds(other, 'triage').out, /Live dossiers:\n- demo: plan;/)
  assert.doesNotMatch(ds(other, 'triage').out, /O100/)
})

test('the main checkout on main finds a dossier whose branch lives in a worktree', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  const other = otherRepo('unrelated')
  sh(other, 'git switch -q main && git worktree add -q ../tree -b demo-lane-2')
  assert.equal(sh(other, 'git branch --show-current'), 'main')
  assert.match(ds(other, 'status').out, /^demo · plan · 0\/3/)
  assert.match(ds(other, 'triage').out, /Live dossiers:\n- demo: plan;/)
})

test('a repo that holds no branch of the dossier shows nothing', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  const other = otherRepo('unrelated')
  assert.equal(ds(other, 'status').out, '')
  assert.doesNotMatch(ds(other, 'triage').out, /demo/)
})

test('a dossier is not borrowed when its own repo holds the branch', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  sh(cwd, 'git branch demo')
  assert.equal(ds(otherRepo('demo'), 'status').out, '')
})

test('a garbage pin, a deleted repo and an unreadable dossier are skipped, never an error', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  const state = join(process.env.DS_STATE_DIR ?? '', 'sessions')
  const gone = join(mkdtempSync(join(tmpdir(), 'ds-gone-')), 'x', '.scratchpad', 'dossier', '2026-11-14-demo')
  const broken = join(mkdtempSync(join(tmpdir(), 'ds-bad-')), '.scratchpad', 'dossier', '2026-11-14-demo')
  mkdirSync(join(broken, 'DOSSIER.md'), { recursive: true })
  const notDir = join(mkdtempSync(join(tmpdir(), 'ds-file-')), '.scratchpad')
  file(notDir, 'x')
  file(join(state, 's-garbage'), 'not a path\n')
  file(join(state, 's-gone'), `${gone}\n`)
  file(join(state, 's-broken'), `${broken}\n`)
  file(join(state, 's-file'), `${join(dirname(notDir), '.scratchpad', 'dossier', '2026-11-14-demo')}\n`)
  mkdirSync(join(state, 's-dir'))
  const other = otherRepo('demo')
  assert.equal(ds(other, 'status').code, 0)
  assert.match(ds(other, 'status').out, /^demo · plan/)
  assert.equal(ds(other, 'triage').code, 0)
  assert.match(ds(other, 'triage').out, /Live dossiers:\n- demo: plan;/)
})

test('close moves the pin of the session to the dossier it worked on last, else removes it', () => {
  const cwd = repo()
  planned(cwd)
  const pinFile = join(process.env.DS_STATE_DIR ?? '', 'sessions', 's-close')
  const own = (slug: string, at: string): string => {
    process.env.DS_NOW = at
    return ds(cwd, 'new', slug).out
  }
  process.env.CLAUDE_CODE_SESSION_ID = 's-close'
  const older = own('older', '2026-11-15 00:00')
  own('newer', '2026-11-16 00:00')
  const held = own('held', '2026-11-17 00:00')
  const heldLine = /^row: (O\d+)$/m.exec(file(held))?.[1] ?? ''
  assert.equal(ds(cwd, 'set', heldLine, 'wait', 'paused: later').code, 0)
  file(join(dirname(older), 'worklog.md'), '# Worklog: older\n\n- 2026-11-18 00:00 note latest\n')
  own('done-with', '2026-11-19 00:00')
  assert.equal(ds(cwd, 'close', '--dossier', 'done-with', '--drop', 'no').code, 0)
  assert.equal(used(cwd, 's-close'), 'older', 'the newest worklog line wins, and a held dossier does not count')
  assert.equal(ds(cwd, 'close', '--dossier', 'newer', '--drop', 'no').code, 0)
  assert.equal(used(cwd, 's-close'), 'older', 'closing another dossier moves no pin')
  assert.equal(ds(cwd, 'close', '--dossier', 'older', '--drop', 'no').code, 0)
  assert.equal(used(cwd, 's-close'), '')
  assert.equal(existsSync(pinFile), false, 'demo never saw this session, and held is held')
  delete process.env.CLAUDE_CODE_SESSION_ID
  process.env.DS_NOW = '2026-11-14 00:00'
})

test('a borrowed row names its repo in where', () => {
  const cwd = repo()
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  const other = otherRepo('demo')
  const wait = JSON.parse(ds(other, 'triage', '--json').out).wait as { id: string; where: string }[]
  assert.deepEqual(
    wait.map((flag) => flag.where),
    [`${basename(cwd)}/demo`],
  )
  assert.match(ds(other, 'triage').out, new RegExp(`\\(${basename(cwd)}/demo;`))
})
