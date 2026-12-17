import assert from 'node:assert/strict'
import { cpSync, existsSync, realpathSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { startSession } from '../engine/session.ts'
import { git, run } from '../engine/sh.ts'
import { ds, file, repo } from './kit.ts'

test('a relocated ds shares the main ledger across worktrees and keeps session pins separate', async () => {
  const main = realpathSync(repo())
  const root = dirname(main)
  try {
    const plugin = join(root, 'installed plugins', 'dossier')
    for (const dir of ['cli', 'engine']) cpSync(join(import.meta.dirname, '..', dir), join(plugin, dir), { recursive: true })
    const tree = join(root, 'work tree')
    git(main, 'worktree', 'add', '-q', '-b', 'feature', tree, 'main')
    const invoke = (cwd: string, session: string, ...args: string[]) =>
      run(['sh', join(plugin, 'cli/ds'), ...args], cwd, { env: { CLAUDE_CODE_SESSION_ID: session } })
    const pins = (session: string) => {
      const { dossiers } = JSON.parse(ds(main, 'rows', '--json', '--session', session).out) as { dossiers: { slug: string; pinned: boolean }[] }
      return dossiers.filter((d) => d.pinned).map((d) => d.slug)
    }

    const opened = invoke(tree, 'author', 'new', 'feature')
    assert.equal(opened.code, 0, opened.err)
    assert.equal(dirname(opened.out.trim()), ds(main, 'path').out)
    const other = invoke(main, 'other', 'new', 'unrelated')
    assert.equal(other.code, 0, other.err)
    assert.deepEqual(pins('author'), ['feature'])
    assert.deepEqual(pins('other'), ['unrelated'])

    const row = ds(tree, 'add', 'Approve the deploy', '--who', 'H', '--state', 'wait')
    assert.equal(row.code, 0, row.err)
    const due = ds(tree, 'add', 'Check deployment', '--state', 'later', '--tail', 'until 2026-11-13', '--register')
    assert.equal(due.code, 0, due.err)
    const reminder = await startSession(
      plugin,
      tree,
      async (argv, { cwd, timeoutMs }) => {
        const { code, out } = run(argv, cwd, { timeoutMs })
        return { exitCode: code, stdout: out }
      },
      { from: 'author', to: 'resumed' },
    )
    assert.match(reminder ?? '', /^ds triage:\nDeferred and now due:\n- O\d+ Check deployment /)
    assert.deepEqual(pins('resumed'), ['feature'])
    const closed = invoke(main, 'resumed', 'close', 'stopped before deployment')
    assert.equal(closed.code, 0, closed.err)
    assert.ok(file(join(main, '.scratchpad/OPEN-WORK.md')).split('\n').includes(row.out))
    assert.deepEqual(pins('author'), [])
    assert.deepEqual(pins('resumed'), [])
    assert.deepEqual(pins('other'), ['unrelated'])
    assert.equal(existsSync(join(tree, '.scratchpad')), false)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an adapter pin takes precedence over an inherited Claude ID and never falls through on invalid input', () => {
  const main = repo()
  try {
    const cli = join(import.meta.dirname, '../cli/ds')
    const invoke = (env: Record<string, string>, ...args: string[]) => run(['sh', cli, ...args], main, { env: { CLAUDE_CODE_SESSION_ID: 'shared', ...env } })
    const claude = invoke({}, 'new', 'original')
    assert.equal(claude.code, 0, claude.err)
    for (const host of ['omp', 'pi']) {
      const opened = invoke({ DS_SESSION_ID: `${host}-shared` }, 'new', host)
      assert.equal(opened.code, 0, opened.err)
    }
    for (const host of ['omp', 'pi']) {
      const path = invoke({ DS_SESSION_ID: `${host}-shared` }, 'path')
      assert.equal(path.out.trim(), ds(main, 'path', '--dossier', host).out)
    }
    assert.equal(invoke({ PI_SESSION_ID: 'pi-shared' }, 'path').out.trim(), dirname(claude.out.trim()))
    for (const id of ['', '../shared', 'x'.repeat(81)]) {
      const refused = invoke({ DS_SESSION_ID: id }, 'path')
      assert.equal(refused.code, 1)
      assert.match(refused.err, /more than one live dossier/)
    }
  } finally {
    rmSync(dirname(main), { recursive: true, force: true })
  }
})
