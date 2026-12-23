import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { checkedPlan, ds, file, planned, repo, sh } from './kit.ts'

const NOT_STARTED = /the build is not started: run ds anchors in the worktree of demo/

test('a plan stage dossier takes no agent task in now, by ds set or by ds add', () => {
  const cwd = repo()
  const path = planned(cwd)
  const register = join(cwd, '.scratchpad/OPEN-WORK.md')
  const before = [file(path), file(register)]
  for (const argv of [
    ['set', 'O1', 'now'],
    ['set', 'O3', 'now', '--who', 'A'],
    ['add', 'Do more', '--state', 'now'],
  ]) {
    const refused = ds(cwd, ...argv)
    assert.equal(refused.code, 1, argv.join(' '))
    assert.match(refused.err, NOT_STARTED, argv.join(' '))
  }
  assert.deepEqual([file(path), file(register)], before)
  assert.equal(ds(cwd, 'add', 'Next one').out, '- O101 next A Next one', 'a refused add takes no number')
})

test('a plan stage leaves operator tasks, register lines and other states alone', () => {
  const cwd = repo()
  planned(cwd)
  assert.equal(ds(cwd, 'set', 'O3', 'now', '--who', 'H').code, 0)
  assert.equal(ds(cwd, 'set', 'O1', 'now', '--who', 'H').code, 0)
  assert.equal(ds(cwd, 'set', 'O2', 'wait', 'a reason').code, 0)
  assert.equal(ds(cwd, 'add', 'Read the page', '--who', 'H', '--state', 'now').code, 0)
  assert.equal(ds(cwd, 'add', 'Loose work', '--state', 'now', '--register').code, 0)
  assert.equal(ds(cwd, 'set', 'O100', 'now').code, 0)
})

test('a built dossier takes an agent task in now', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('state: plan', 'state: build'))
  assert.equal(ds(cwd, 'set', 'O1', 'now').code, 0)
  assert.equal(ds(cwd, 'add', 'Do more', '--state', 'now').code, 0)
})

const stage = (cwd: string, ...argv: string[]) => {
  const done = ds(cwd, 'stage', ...argv)
  assert.equal(done.code, 0, done.err)
  assert.equal(done.out.split('\n').length, 1)
  const { root: _, ...rest } = JSON.parse(done.out) as { root?: string }
  return rest
}

const rootOf = (cwd: string): string => (JSON.parse(ds(cwd, 'stage', 'demo').out) as { root: string }).root

const PLAN_STAGE = { slug: 'demo', state: 'plan', held: false, next: 'next: /dossier:plan — run ds check --baseline' }

test('stage prints the dossier of a branch or a lane, and {} for a branch with none', () => {
  const cwd = repo()
  planned(cwd)
  assert.deepEqual(stage(cwd), {}, 'main')
  assert.deepEqual(stage(cwd, 'demo'), PLAN_STAGE)
  assert.deepEqual(stage(cwd, 'demo-lane-2'), PLAN_STAGE)
  assert.deepEqual(stage(cwd, 'demonstration'), {})
  sh(cwd, 'git checkout -q -b demo')
  assert.deepEqual(stage(cwd), PLAN_STAGE, 'the branch of the work tree')
  sh(cwd, 'git checkout -q --detach')
  assert.deepEqual(stage(cwd), {}, 'a detached HEAD')
})

test('stage gives the build step, and an empty next for a held dossier', () => {
  const cwd = repo()
  checkedPlan(cwd)
  ds(cwd, 'log', 'subtract: nothing to cut')
  sh(cwd, 'git checkout -q -b demo')
  assert.equal(ds(cwd, 'anchors').code, 0)
  assert.deepEqual(stage(cwd), { slug: 'demo', state: 'build', held: false, next: 'next: /dossier:build' })
  assert.equal(ds(cwd, 'set', 'O100', 'wait', 'paused: later').code, 0)
  assert.deepEqual(stage(cwd), { slug: 'demo', state: 'build', held: true, next: '' })
})

function snapshot(dir: string): string {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .map((path) => `${path} ${statSync(path).mtimeMs} ${readFileSync(path, 'utf8')}`)
    .join('\n')
}

test('stage writes nothing and moves no pin, also for a branch that a ship renamed', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('branch: demo', 'branch: feat/cc-abc123-demo'))
  sh(cwd, 'git branch feat/cc-abc123-demo && git branch -m feat/cc-abc123-demo feat/demo && git checkout -q feat/demo')
  const dirs = [join(cwd, '.scratchpad'), process.env.DS_STATE_DIR ?? '']
  const before = dirs.map(snapshot)
  process.env.CLAUDE_CODE_SESSION_ID = 's-read'
  assert.deepEqual(stage(cwd), PLAN_STAGE)
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.deepEqual(dirs.map(snapshot), before)
})

function otherRepo(branch: string): string {
  const dir = join(mkdtempSync(join(tmpdir(), 'ds-other-')), 'repo')
  mkdirSync(dir, { recursive: true })
  sh(dir, `git init -q -b main && git commit -q --allow-empty -m "chore: init" && git switch -q -c ${branch}`)
  return dir
}

function pinned(cwd: string): string {
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  const path = planned(cwd)
  delete process.env.CLAUDE_CODE_SESSION_ID
  return path
}

test('stage finds a dossier kept in the ledger of another repo', () => {
  const cwd = repo()
  pinned(cwd)
  const other = otherRepo('demo')
  assert.deepEqual(stage(other), PLAN_STAGE)
  assert.deepEqual([rootOf(cwd), rootOf(other)], [realpathSync(cwd), realpathSync(cwd)], 'the ledger, from either repo')
  assert.deepEqual(stage(other, 'demo-lane-1'), {}, 'this repo holds no such branch')
  sh(other, 'git switch -q main')
  assert.deepEqual(stage(other), {})
  assert.deepEqual(stage(other, 'demo'), PLAN_STAGE)
})

test('stage exits 1 with the reason, never {}, for a ledger it cannot read', () => {
  const outside = mkdtempSync(join(tmpdir(), 'ds-none-'))
  assert.match(ds(outside, 'stage', 'demo').err, /not inside a git repository/)

  const cwd = repo()
  const path = pinned(cwd)
  const other = otherRepo('demo')
  for (const locked of [path, dirname(dirname(path))]) {
    const mode = statSync(locked).mode
    chmodSync(locked, 0)
    try {
      for (const where of [cwd, other]) {
        const refused = ds(where, 'stage', 'demo')
        assert.equal(refused.code, 1, `${locked} from ${where}`)
        assert.equal(refused.out, '')
        assert.match(refused.err, /cannot read the ledger: .*EACCES/)
      }
    } finally {
      chmodSync(locked, mode)
    }
  }
})

test('stage finds a dossier of another ledger that its session has left for a second one', () => {
  const cwd = repo()
  pinned(cwd)
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  assert.equal(ds(cwd, 'new', 'second').code, 0)
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.deepEqual(stage(otherRepo('demo')), PLAN_STAGE)
})

test('stage exits 1 when an unreadable file of another ledger or a pin may hide the dossier', () => {
  const cwd = repo()
  const path = pinned(cwd)
  process.env.CLAUDE_CODE_SESSION_ID = 's-home'
  const sibling = ds(cwd, 'new', 'second').out
  delete process.env.CLAUDE_CODE_SESSION_ID
  const other = otherRepo('demo')
  const sessions = join(process.env.DS_STATE_DIR ?? '', 'sessions')
  for (const [locked, branch] of [
    [path, 'demo'],
    [join(sessions, 's-home'), 'demo'],
    [sessions, 'demo'],
    [sibling, 'unmatched'],
  ] as const) {
    sh(other, `git branch -f ${branch === 'demo' ? 'spare' : branch}`)
    const mode = statSync(locked).mode
    chmodSync(locked, 0)
    try {
      const refused = ds(other, 'stage', branch)
      assert.equal(refused.code, 1, locked)
      assert.equal(refused.out, '', locked)
      assert.match(refused.err, /cannot read the ledger: .*EACCES/, locked)
    } finally {
      chmodSync(locked, mode)
    }
  }
})

test('stage skips a pin of a repo or a dossier that is gone', () => {
  const cwd = repo()
  pinned(cwd)
  const gone = join(mkdtempSync(join(tmpdir(), 'ds-gone-')), 'x', '.scratchpad', 'dossier', '2026-11-14-demo')
  file(join(process.env.DS_STATE_DIR ?? '', 'sessions', 's-gone'), `${gone}\n`)
  file(join(process.env.DS_STATE_DIR ?? '', 'sessions', 's-garbage'), 'not a path\n')
  assert.deepEqual(stage(otherRepo('unrelated'), 'demo'), {})
  assert.deepEqual(stage(otherRepo('demo')), PLAN_STAGE)
})
