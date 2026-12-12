import assert from 'node:assert/strict'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { ds, file, repo } from './kit.ts'

const register = (body: string) => `# Open work\n\n## Rows\n\n${body}\n\n## Notes\n`
const PAGE = '# Program: Identity on standards\n\n## Goal\n\n## Decisions\n\n## Map\n\n| line | lane | brief |\n|---|---|---|\n\n## Notes\n'

test('program: new writes the page and its line, add writes a line and a map row', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 done A Ship the base · a1b2c3\n- O11 next A Build the feature'))
  const before = file(open)

  const made = ds(cwd, 'program', 'new', 'identity', 'Identity on standards')
  assert.equal(made.code, 0, made.err)
  assert.equal(made.out, join(realpathSync(cwd), '.scratchpad/dossier/_programs/identity/PROGRAM.md'))
  assert.equal(file(made.out), PAGE)
  assert.equal(file(open), before)

  const seed = ds(cwd, 'program', 'add', 'identity', 'Build the seed', '--after', 'O10,O11', '--lane', 'B', '--brief', 'seeds | ids')
  assert.equal(seed.code, 0, seed.err)
  assert.equal(seed.out, '- O12 next A Build the seed · after O10, O11')
  const go = ds(cwd, 'program', 'add', 'identity', 'Give', 'the', 'go', '--who', 'H')
  assert.equal(go.out, '- O13 next H Give the go')
  assert.equal(file(open), before.replace('Build the feature', 'Build the feature\n- O12 next A Build the seed · after O10, O11\n- O13 next H Give the go'))
  assert.equal(file(made.out), PAGE.replace('|---|---|---|', '|---|---|---|\n| O12 | B | seeds \\| ids |\n| O13 |  |  |'))
  assert.match(ds(cwd, 'next').err, /no live dossier/)
})

test('program: add --line maps an existing line, and bad input is refused', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 done A Ship the base · a1b2c3\n- O11 next A Build the feature'))
  const page = ds(cwd, 'program', 'new', 'p', 'Identity on standards').out
  const mapped = ds(cwd, 'program', 'add', 'p', '--line', 'O11', '--lane', 'A')
  assert.equal(mapped.code, 0, mapped.err)
  assert.equal(mapped.out, '- O11 next A Build the feature')
  assert.equal(file(page), PAGE.replace('|---|---|---|', '|---|---|---|\n| O11 | A |  |'))
  const before = [file(open), file(page)]

  for (const [argv, code, why] of [
    [['program', 'new', 'Bad Slug', 'T'], 2, /usage/],
    [['program', 'new', 'q'], 2, /usage/],
    [['program', 'new', 'p', 'Again'], 1, /program p already exists/],
    [['program', 'add', 'nope', 'Build x'], 1, /no program nope/],
    [['program', 'add', 'p', '--line', 'O99'], 1, /no line O99/],
    [['program', 'add', 'p', '--line', 'O11'], 1, /O11 is already on the map/],
    [['program', 'add', 'p', 'Build x', '--line', 'O10'], 2, /usage/],
    [['program', 'add', 'p', '--line', 'X1'], 2, /usage/],
    [['program', 'add', 'p', '--line', 'O10', '--after', 'O11'], 2, /usage/],
    [['program', 'add', 'p', '--line', 'O10', '--who', 'H'], 2, /usage/],
    [['program', 'add', 'p'], 2, /usage/],
    [['program', 'add', 'p', 'Build x', '--after', 'O10,x'], 2, /--after/],
    [['program', 'add', 'p', 'Build x', '--who', 'X'], 2, /who must be A or H/],
    [['program', 'add', 'p', 'Build `x`'], 1, /code marks/],
  ] as const) {
    const done = ds(cwd, ...argv)
    assert.equal(done.code, code, argv.join(' '))
    assert.match(done.err, why)
  }
  assert.deepEqual([file(open), file(page)], before)
  assert.equal(existsSync(join(process.env.DS_STATE_DIR ?? '', 'next-id')), false)
})

const STATUS = `identity · done 1/12 · yours 1 · ready 1 · blocked 1

Done (1)
- O10 Ship the base · lane A · a1b2c3

Dropped (1)
- O11 Old idea · replaced by a new plan

In progress (2)
- O12 dossier 2026-11-14-feature · lane A · build · 1/3 · next O51
- O20 Hand work

Waits on you (1)
- O13 Give the go

Ready to start (1)
- O15 Build part two · lane B

Blocked (1)
- O16 Build part three · lane B · waits on O15 Build part two, O30 Outside work, O51 Second part, O77 (in no ledger file)

Paused (1)
- O14 Hold this · paused: the operator stopped it

Later (1)
- O17 Someday · until 2027-01-01

Fix the page (3)
- O18 Broken tail · its tail is not after O<N>, O<M>: after O10 and more
- O19 · not in OPEN-WORK.md
- G1 · not a line ID`

test('program: status groups the lines in plain words', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  assert.deepEqual(ds(cwd, 'program', 'status'), { code: 0, out: 'no program in this ledger; start one with ds program new <slug> "<title>"', err: '' })
  file(
    open,
    register(
      [
        '- O10 done A Ship the base · a1b2c3',
        '- O11 drop A Old idea · replaced by a new plan',
        '- O12 next A dossier 2026-11-14-feature',
        '- O13 next H Give the go · after O10',
        '- O14 wait H Hold this · paused: the operator stopped it',
        '- O15 next A Build part two · after O10',
        '- O16 next A Build part three · after O15, O30, O51, O77',
        '- O17 later A Someday · until 2027-01-01',
        '- O18 next A Broken tail · after O10 and more',
        '- O20 now A Hand work',
        '- O30 next A Outside work',
      ].join('\n'),
    ),
  )
  const plan = join(cwd, '.scratchpad/dossier/2026-11-14-feature/DOSSIER.md')
  file(
    plan,
    '# feature\n\nstate: build\nbranch: feature\nbase: main\npr: \nchecked: -\nrow: O12\n\n## Rows\n\n- O50 done A First part · abc1234\n- O51 next A Second part\n- O52 next A Third part · after O51\n',
  )
  const page = ds(cwd, 'program', 'new', 'identity', 'Identity on standards').out
  const map = ['O10 | A', 'O11 |', 'O12 | A', 'O13 |', 'O14 |', 'O15 | B', 'O16 | B', 'O17 |', 'O18 |', 'O19 |', 'G1 |', 'O20 |']
  file(page, file(page).replace('|---|---|---|', ['|---|---|---|', ...map.map((cells) => `| ${cells} | |`)].join('\n')))
  const before = [open, plan, page].map((path) => file(path))

  process.env.CLAUDE_CODE_SESSION_ID = 'status-reader'
  assert.deepEqual(ds(cwd, 'program', 'status', 'identity'), { code: 0, out: STATUS, err: '' })
  assert.equal(ds(cwd, 'program', 'status').out, STATUS)
  assert.match(ds(cwd, 'program', 'status', 'nope').err, /no program nope/)
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.deepEqual(
    [open, plan, page].map((path) => file(path)),
    before,
  )
  assert.equal(existsSync(join(cwd, '.scratchpad/dossier/2026-11-14-feature/.sessions')), false)

  ds(cwd, 'program', 'new', 'other', 'Other work')
  ds(cwd, 'program', 'add', 'other', '--line', 'O10')
  assert.equal(ds(cwd, 'program', 'status').out, 'identity · done 1/12 · yours 1 · ready 1 · blocked 1\nother · done 1/1 · yours 0 · ready 0 · blocked 0')
})

test('program: new --adopt takes a ready line and refuses the rest', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  const home = join(cwd, '.scratchpad/dossier')
  file(
    open,
    register(
      [
        '- O10 done A Ship the base · a1b2c3',
        '- O11 next A Build the feature · after O10',
        '- O12 next A Build the next part · after O11',
        '- O13 later A Someday · until 2027-01-01',
        '- O14 wait H Hold this · paused: the operator stopped it',
        '- O15 now A Running work',
        '- O16 drop A Gone work · replaced',
        '- O17 next A Taken before',
        '- O18 wait A Ready gate · after O10',
        '- O19 next H Give the go · after O10',
      ].join('\n'),
    ),
  )
  file(join(home, '_archive/2026-11-01-old/DOSSIER.md'), '# old\n\nstate: done\nrow: O17\n\n## Rows\n')
  const before = file(open)

  for (const [id, why] of [
    ['O99', /no line O99/],
    ['O10', /O10 is done/],
    ['O12', /waits on O11/],
    ['O13', /O13 is later/],
    ['O14', /O14 is paused/],
    ['O15', /O15 is now/],
    ['O16', /O16 is drop/],
    ['O17', /2026-11-01-old already names O17/],
    ['O19', /O19 is an operator line; .*: ds set O19 next --who A$/],
  ] as const) {
    const done = ds(cwd, 'new', 'feature', '--adopt', id)
    assert.equal(done.code, 1, id)
    assert.match(done.err, why)
  }
  assert.match(ds(cwd, 'new', 'feature', '--adopt', 'X1').err, /usage/)
  assert.equal(file(open), before)
  assert.deepEqual(readdirSync(home), ['_archive'])

  const done = ds(cwd, 'new', 'feature', '--adopt', 'O11', '--branch', 'feat/feature')
  assert.equal(done.code, 0, done.err)
  const plan = file(done.out)
  assert.match(plan, /^row: O11$/m)
  assert.match(plan, /^branch: feat\/feature$/m)
  assert.equal(file(open), before.replace('- O11 next A Build the feature · after O10', '- O11 next A dossier 2026-11-14-feature'))
  assert.match(file(join(home, '2026-11-14-feature/worklog.md')), /adopt O11 was: next A Build the feature · after O10/)
  assert.equal(existsSync(join(process.env.DS_STATE_DIR ?? '', 'next-id')), false)

  assert.match(ds(cwd, 'new', 'again', '--adopt', 'O11').err, /2026-11-14-feature already names O11/)
  assert.equal(ds(cwd, 'new', 'gate', '--adopt', 'O18').code, 0)
  assert.match(file(open), /^- O18 next A dossier 2026-11-14-gate$/m)
})
