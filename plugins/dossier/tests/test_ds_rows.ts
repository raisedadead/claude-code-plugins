import assert from 'node:assert/strict'
import { appendFileSync, chmodSync, existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { builtRow, ds, file, planned, repo, sh } from './kit.ts'

type Listed = {
  slug: string
  state: string
  done: number
  rows: number
  pinned: boolean
  needs: string[]
  hold?: unknown
  repo?: string
  next?: string
  items: { id: string; note?: string }[]
}
const listed = (cwd: string, ...argv: string[]): Listed[] => JSON.parse(ds(cwd, 'rows', '--json', ...argv).out).dossiers
const pins = (cwd: string, session: string): [string, string | undefined][] =>
  listed(cwd, '--session', session)
    .filter((d) => d.pinned)
    .map((d) => [d.slug, d.repo])
const as = <T>(session: string, run: () => T): T => {
  process.env.CLAUDE_CODE_SESSION_ID = session
  try {
    return run()
  } finally {
    delete process.env.CLAUDE_CODE_SESSION_ID
  }
}
const dossierFile = (cwd: string, slug: string): string =>
  join(sh(cwd, 'git rev-parse --show-toplevel'), '.scratchpad/dossier', sh(cwd, `ls .scratchpad/dossier | grep ${slug}`), 'DOSSIER.md')

test('ds rows: each live dossier with its counts, its operator rows and its open rows in plan order', () => {
  const cwd = repo()
  planned(cwd)
  builtRow(cwd, 'O2', 'built')
  assert.deepEqual(listed(cwd), [
    {
      slug: 'demo',
      state: 'plan',
      done: 1,
      rows: 3,
      pinned: false,
      next: 'O1 Add the b module',
      needs: ['O3'],
      items: [
        { id: 'O1', state: 'next', who: 'A', title: 'Add the b module', tail: '', note: 'Keep it short.' },
        { id: 'O3', state: 'wait', who: 'H', title: 'Approve the PR', tail: '' },
      ],
    },
  ])
})

test('ds rows: a session pins only the dossier of its last plan, build or ship command', () => {
  const other = repo()
  planned(other)
  const otherRoot = sh(other, 'git rev-parse --show-toplevel')
  const cwd = repo()
  planned(cwd)
  ds(cwd, 'new', 'second')
  assert.deepEqual(pins(cwd, 's-one'), [], 'no command yet')
  as('s-one', () => ds(cwd, 'next', '--dossier', 'demo'))
  assert.deepEqual(
    listed(cwd, '--session', 's-one').map((d) => [d.slug, d.pinned]),
    [
      ['demo', true],
      ['second', false],
    ],
  )
  assert.deepEqual(
    listed(cwd).map((d) => d.pinned),
    [false, false],
    'no session, no pin',
  )
  as('s-one', () => ds(cwd, 'new', 'third'))
  assert.deepEqual(pins(cwd, 's-one'), [['third', undefined]], 'ds new moves the pin')
  as('s-one', () => ds(other, 'next'))
  assert.deepEqual(pins(cwd, 's-one'), [['demo', otherRoot]], 'a dossier of another repo, once, with its repo')
  assert.deepEqual(pins(other, 's-one'), [['demo', undefined]])
  const link = join(dirname(cwd), 'link')
  symlinkSync(cwd, link)
  process.env.DS_ROOT = link
  as('s-one', () => ds(link, 'next', '--dossier', 'second'))
  delete process.env.DS_ROOT
  assert.deepEqual(pins(cwd, 's-one'), [['second', undefined]], 'a pin made through a symlinked root')
  const second = dossierFile(cwd, 'second')
  file(second, file(second).replace('state: plan', 'state: done'))
  assert.deepEqual(pins(cwd, 's-one'), [], 'the pinned dossier closed')
  assert.deepEqual(pins(other, 's-one'), [])
})

test('ds rows: each plan, build or ship command moves the pin, also when it refuses', () => {
  const cwd = repo()
  planned(cwd)
  const other = ds(cwd, 'new', 'other').out
  const findings = join(dirname(other), 'findings.md')
  file(findings, 'note: x\nVERDICT: CHANGES\n')
  const verbs = [
    ['check'],
    ['pack', 'plan'],
    ['record', 'plan', findings],
    ['amend', findings],
    ['anchors'],
    ['next'],
    ['mission', 'O9'],
    ['verify', 'O9'],
    ['done', 'O9'],
    ['integrate', 'lane'],
    ['pack', 'review'],
    ['record', 'review', findings],
    ['shape'],
    ['ci'],
  ]
  for (const argv of verbs) {
    as('s-one', () => {
      ds(cwd, 'next', '--dossier', 'demo')
      ds(cwd, ...argv, '--dossier', 'other')
    })
    assert.deepEqual(pins(cwd, 's-one'), [['other', undefined]], argv.join(' '))
  }
})

test('ds rows: each command that writes to a dossier moves the pin', () => {
  const cwd = repo()
  planned(cwd)
  ds(cwd, 'new', 'other')
  const id = ds(cwd, 'add', 'A row of the other dossier', '--dossier', 'other').out.split(' ')[1] ?? ''
  const verbs = [
    ['add', 'Another row', '--dossier', 'other'],
    ['log', 'a note', '--dossier', 'other'],
    ['set', id, 'done', 'built'],
  ]
  for (const argv of verbs) {
    as('s-one', () => {
      ds(cwd, 'next', '--dossier', 'demo')
      assert.equal(ds(cwd, ...argv).code, 0, argv.join(' '))
    })
    assert.deepEqual(pins(cwd, 's-one'), [['other', undefined]], argv.join(' '))
  }
  as('s-one', () => {
    ds(cwd, 'next', '--dossier', 'demo')
    const added = ds(cwd, 'add', 'A register row', '--register')
    const line = added.out.split(' ')[1] ?? ''
    assert.equal(added.code, 0)
    assert.equal(ds(cwd, 'set', line, 'done', 'built').code, 0)
    assert.match(ds(cwd, 'add', 'Fix', 'T4', 'again', '--dossier', 'other').err, /another ID/, 'an add refused after it picks the dossier')
  })
  assert.deepEqual(pins(cwd, 's-one'), [['demo', undefined]], 'a register row, added or set, and a refused add leave the pin')
  assert.match(ds(cwd, 'set', 'O999', 'nope').err, /state must be one of/, 'a bad state is refused before the row lookup')
})

test('ds pin --from carries the pin of the session before a /clear to the new session', () => {
  const cwd = repo()
  planned(cwd)
  ds(cwd, 'new', 'other')
  as('s-old', () => ds(cwd, 'next', '--dossier', 'other'))
  assert.equal(ds(cwd, 'pin', '--from', 's-old', '--session', 's-new').code, 0)
  assert.deepEqual(pins(cwd, 's-new'), [['other', undefined]])
  assert.equal(ds(cwd, 'pin', '--from', 's-none', '--session', 's-empty').code, 0)
  assert.deepEqual(pins(cwd, 's-empty'), [])
  assert.equal(ds(cwd, 'pin', '--from', '../x', '--session', 's-bad').code, 2)
})

test('ds: with two live dossiers, a pinned session needs no --dossier', () => {
  const cwd = repo()
  planned(cwd)
  const other = ds(cwd, 'new', 'other').out
  as('s-one', () => {
    ds(cwd, 'next', '--dossier', 'other')
    assert.equal(ds(cwd, 'log', 'a pinned note').code, 0)
  })
  assert.match(file(join(dirname(other), 'worklog.md')), /a pinned note/)
  assert.equal(ds(cwd, 'log', 'no pin').code, 1, 'a session with no pin still names one')
})

test('ds rows: a read moves no pin', () => {
  const cwd = repo()
  const state = process.env.DS_STATE_DIR ?? ''
  planned(cwd)
  const other = ds(cwd, 'new', 'other').out
  as('s-one', () => {
    ds(cwd, 'next', '--dossier', 'demo')
    for (const argv of [
      ['handoff', '--dossier', 'other'],
      ['turn', '--dossier', 'other'],
      ['lint', '--dossier', 'other'],
      ['path', '--dossier', 'other'],
      ['lanes', '--dossier', 'other'],
      ['ship-args', '--dossier', 'other'],
      ['status'],
      ['rows', '--json', '--session', 's-one'],
    ])
      ds(cwd, ...argv)
  })
  assert.deepEqual(pins(cwd, 's-one'), [['demo', undefined]])
  assert.equal(existsSync(join(dirname(other), '.sessions')), false, 'no read records the session')
  as('s-one', () => assert.equal(ds(cwd, 'close', 'stopped', '--dossier', 'other').code, 0))
  assert.deepEqual(pins(cwd, 's-one'), [['demo', undefined]], 'closing another dossier keeps the pin')
  listed(cwd, '--session', 's-two')
  assert.equal(existsSync(join(state, 'sessions', 's-two')), false, 'ds rows writes no pin')
})

test('ds rows: done --cite on main pins no dossier', () => {
  const cwd = repo()
  const path = planned(cwd)
  const register = join(sh(cwd, 'git rev-parse --show-toplevel'), '.scratchpad/OPEN-WORK.md')
  file(register, '# Open work\n\n## Rows\n\n- O1054 next H Decide\n')
  const state = process.env.DS_STATE_DIR ?? ''
  as('s-one', () => assert.equal(ds(cwd, 'done', 'O1054', '--cite', 'decided').code, 0))
  assert.match(file(register), /^- O1054 done H Decide · decided$/m)
  assert.equal(existsSync(join(state, 'sessions', 's-one')), false)
  assert.equal(existsSync(join(dirname(path), '.sessions')), false)
  assert.deepEqual(pins(cwd, 's-one'), [])
})

test('ds rows: a sessions file of ledger roots pins nothing', () => {
  const other = repo()
  planned(other)
  const otherRoot = sh(other, 'git rev-parse --show-toplevel')
  const cwd = repo()
  planned(cwd)
  const session = join(process.env.DS_STATE_DIR ?? '', 'sessions', 's-one')
  file(session, `${otherRoot}\n${sh(cwd, 'git rev-parse --show-toplevel')}\n`)
  assert.deepEqual(pins(cwd, 's-one'), [], 'the roots an older ds wrote')
  assert.deepEqual(pins(other, 's-one'), [])
  as('s-one', () => ds(cwd, 'next'))
  appendFileSync(session, `${otherRoot}\n`)
  assert.deepEqual(pins(cwd, 's-one'), [['demo', undefined]], 'a root line an older ds appended after the pin')
  assert.deepEqual(pins(cwd, '../s-one'), [])
  as('s-one', () => ds(other, 'next'))
  const demo = dossierFile(other, 'demo')
  chmodSync(demo, 0)
  assert.deepEqual(
    listed(cwd, '--session', 's-one').map((d) => [d.slug, d.pinned]),
    [['demo', false]],
    'an unreadable pinned dossier leaves out its repo, not this one',
  )
  chmodSync(demo, 0o644)
  rmSync(otherRoot, { recursive: true, force: true })
  assert.deepEqual(
    listed(cwd, '--session', 's-one').map((d) => [d.slug, d.pinned]),
    [['demo', false]],
    'the repo of the pin is gone',
  )
})

test('ds rows: outside a git repo lists only the pinned dossier', () => {
  const cwd = repo()
  planned(cwd)
  ds(cwd, 'new', 'other')
  const outside = mkdtempSync(join(tmpdir(), 'ds-outside-'))
  assert.deepEqual(ds(outside, 'rows', '--json'), { code: 0, out: '{"dossiers":[]}', err: '' })
  assert.deepEqual(listed(outside, '--session', 's-one'), [])
  as('s-one', () => ds(cwd, 'next', '--dossier', 'demo'))
  assert.deepEqual(
    listed(outside, '--session', 's-one').map((d) => [d.slug, d.pinned, d.repo]),
    [['demo', true, sh(cwd, 'git rev-parse --show-toplevel')]],
  )
  assert.deepEqual(listed(outside, '--session', 's-two'), [])
})

test('ds rows: a held dossier carries its hold and needs nothing', () => {
  const cwd = repo()
  planned(cwd)
  ds(cwd, 'set', 'O100', 'wait', 'paused: after the release', '--who', 'H')
  const [demo] = listed(cwd)
  assert.deepEqual(demo?.hold, { id: 'O100', state: 'wait', tail: 'paused: after the release', after: false })
  assert.deepEqual(demo?.needs, [])
  assert.equal(demo?.next, undefined)
  assert.equal(ds(cwd, 'rows').code, 0)
  ds(cwd, 'set', 'O100', 'wait', 'after O1')
  assert.deepEqual(listed(cwd)[0]?.hold, { id: 'O100', state: 'wait', tail: 'after O1', after: true })
})
