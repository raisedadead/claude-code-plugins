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

  const seed = ds(cwd, 'program', 'add', 'identity', 'Build the seed', '--after', 'O10,O11', '--lane', 'B', '--brief', 'seeds | ids. done when the ids resolve')
  assert.equal(seed.code, 0, seed.err)
  assert.equal(seed.out, '- O12 next A Build the seed · after O10, O11')
  const go = ds(cwd, 'program', 'add', 'identity', 'Give', 'the', 'go', '--who', 'H', '--brief', 'Go. done when the operator says go')
  assert.equal(go.out, '- O13 next H Give the go')
  assert.equal(file(open), before.replace('Build the feature', 'Build the feature\n- O12 next A Build the seed · after O10, O11\n- O13 next H Give the go'))
  assert.equal(
    file(made.out),
    PAGE.replace('|---|---|---|', '|---|---|---|\n| O12 | B | seeds \\| ids. done when the ids resolve |\n| O13 |  | Go. done when the operator says go |'),
  )
  assert.match(ds(cwd, 'next').err, /no live dossier/)
})

test('program: add --line maps an existing line, and bad input is refused', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 done A Ship the base · a1b2c3\n- O11 next A Build the feature'))
  const page = ds(cwd, 'program', 'new', 'p', 'Identity on standards').out
  const mapped = ds(cwd, 'program', 'add', 'p', '--line', 'O11', '--lane', 'A', '--brief', 'Feature. done when it builds')
  assert.equal(mapped.code, 0, mapped.err)
  assert.equal(mapped.out, '- O11 next A Build the feature')
  assert.equal(file(page), PAGE.replace('|---|---|---|', '|---|---|---|\n| O11 | A | Feature. done when it builds |'))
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

const STATUS = `identity · active · 1 of 11 parts done: 1 dossier · yours 1 · next 1 · waiting 1

Done (1)
- O10 Ship the base · a1b2c3

Dropped (1)
- O11 Old idea · replaced by a new plan

In progress (2)
- O12 dossier 2026-11-14-feature · build · 1/3 · next O51
- O20 Hand work

Waits on you (1)
- O13 Give the go

Next (1)
- O15 Build part two · start: /dossier:plan, ds new <slug> --adopt O15

Waiting (1)
- O16 Build part three · waits on O15 Build part two, O30 Outside work, O51 Second part, O77 (in no ledger file)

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
  assert.deepEqual(ds(cwd, 'program', 'status', '--json'), { code: 0, out: '{"programs":[]}', err: '' })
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
  const entry = { slug: 'identity', state: 'active', done: 1, total: 11, yours: 1, ready: 1, blocked: 1, next: 'O15 Build part two' }
  assert.deepEqual(JSON.parse(ds(cwd, 'program', 'status', '--json').out), { programs: [entry] })
  assert.deepEqual(Object.keys(JSON.parse(ds(cwd, 'program', 'status', 'identity', '--json').out).programs[0]), [...Object.keys(entry), 'lines'])
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.deepEqual(
    [open, plan, page].map((path) => file(path)),
    before,
  )
  assert.equal(existsSync(join(cwd, '.scratchpad/dossier/2026-11-14-feature/.sessions')), false)

  mapOf(ds(cwd, 'program', 'new', 'other', 'Other work').out, ['O10'])
  assert.equal(
    ds(cwd, 'program', 'status').out,
    'identity · active · 1 of 11 parts done: 1 dossier · yours 1 · next 1 · waiting 1\nother · finished · 1 of 1 parts done: 1 dossier · yours 0 · next 0 · waiting 0',
  )
})

test('program status with a slug prints each line as JSON', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(
    open,
    register(
      [
        '- O10 done A dossier 2026-10-01-base · a1b2c3',
        '- O11 next A dossier 2026-11-14-feature',
        '- O12 next H Give the go · after O11',
        '- O13 next A Build part two',
      ].join('\n'),
    ),
  )
  const plan = (title: string, row: string) => `# ${title}\n\nstate: build\nbranch: b\nrow: ${row}\n\n## Rows\n\n- O50 next A Part\n`
  file(join(cwd, '.scratchpad/dossier/_archive/2026-10-01-base/DOSSIER.md'), plan('base', 'O10'))
  file(join(cwd, '.scratchpad/dossier/2026-11-14-feature/DOSSIER.md'), plan('Ship the feature', 'O11'))
  const page = ds(cwd, 'program', 'new', 'p', 'T').out
  const map = ['| O10 | A | Base. done when it runs |', '| O11 | B | |', '| O12 | | |', '| O13 | B | Two. done when it builds |', '| O19 | C | Gone |']
  file(page, file(page).replace('|---|---|---|', ['|---|---|---|', ...map].join('\n')))

  const [program] = JSON.parse(ds(cwd, 'program', 'status', 'p', '--json').out).programs
  assert.deepEqual(program.lines, [
    {
      id: 'O10',
      state: 'done',
      who: 'A',
      title: 'dossier 2026-10-01-base',
      tail: 'a1b2c3',
      lane: 'A',
      brief: 'Base. done when it runs',
      group: 'Done',
      slug: 'base',
      name: '2026-10-01-base',
    },
    {
      id: 'O11',
      state: 'next',
      who: 'A',
      title: 'Ship the feature',
      tail: '',
      lane: 'B',
      brief: '',
      group: 'In progress',
      slug: 'feature',
      name: '2026-11-14-feature',
    },
    { id: 'O12', state: 'next', who: 'H', title: 'Give the go', tail: 'after O11', lane: '', brief: '', group: 'Waiting' },
    { id: 'O13', state: 'next', who: 'A', title: 'Build part two', tail: '', lane: 'B', brief: 'Two. done when it builds', group: 'Next' },
    { id: 'O19', lane: 'C', brief: 'Gone', group: 'Fix the page' },
  ])
  assert.equal('lines' in JSON.parse(ds(cwd, 'program', 'status', '--json').out).programs[0], false)
})

test('program: status shows paused when only paused lines are open, and leaves dropped lines out of the total', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(
    open,
    register(
      [
        '- O10 done A Ship the base · a1b2c3',
        '- O11 drop A Old idea · replaced',
        '- O12 wait H Hold this · paused: the operator stopped it',
        '- O13 next A Behind the pause · after O12',
        '- O14 later A Someday · until 2027-01-01',
        '- O15 next A Ready work',
        '- O16 next H Give the go · after O10',
      ].join('\n'),
    ),
  )
  const status = (slug: string) => {
    const [program] = JSON.parse(ds(cwd, 'program', 'status', slug, '--json').out).programs
    delete program.lines
    return program
  }
  const make = (slug: string, ids: string[]) => mapOf(ds(cwd, 'program', 'new', slug, 'T').out, ids)
  make('held', ['O10', 'O11', 'O12', 'O13', 'O14'])
  make('ready', ['O12', 'O15'])
  make('yours', ['O12', 'O16'])
  make('plain', ['O10', 'O11'])

  assert.deepEqual(status('held'), { slug: 'held', state: 'paused', done: 1, total: 4, yours: 0, ready: 0, blocked: 1 })
  assert.match(ds(cwd, 'program', 'status', 'held').out, /^held · paused · 1 of 4 parts done: 1 dossier · /)
  assert.equal(status('ready').state, 'active')
  assert.equal(status('yours').state, 'active')
  assert.deepEqual(status('plain'), { slug: 'plain', state: 'finished', done: 1, total: 1, yours: 0, ready: 0, blocked: 0 })
})

test('program: every line done or dropped reads finished', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 done A Ship the base · a1b2c3\n- O11 drop A Old idea · replaced\n- O12 next A Open work'))
  const status = (slug: string) => JSON.parse(ds(cwd, 'program', 'status', slug, '--json').out).programs[0]
  mapOf(ds(cwd, 'program', 'new', 'ended', 'T').out, ['O10', 'O11'])
  mapOf(ds(cwd, 'program', 'new', 'dropped', 'T').out, ['O11'])
  mapOf(ds(cwd, 'program', 'new', 'open', 'T').out, ['O10', 'O12'])
  ds(cwd, 'program', 'new', 'bare', 'T')
  assert.equal(status('ended').state, 'finished')
  assert.equal(status('dropped').state, 'finished', 'a program of dropped lines only')
  assert.equal(status('open').state, 'active')
  assert.equal(status('bare').state, 'active', 'a program with no map line is not finished')
  assert.match(ds(cwd, 'program', 'status', 'ended').out, /^ended · finished · 1 of 1 parts done: 1 dossier · /)
})

test('program: a paused dossier line shows Paused', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 wait A dossier 2026-11-14-feature · paused: vacation\n- O11 next A dossier 2026-11-14-other'))
  for (const [slug, row] of [
    ['feature', 'O10'],
    ['other', 'O11'],
  ] as const)
    file(
      join(cwd, `.scratchpad/dossier/2026-11-14-${slug}/DOSSIER.md`),
      `# ${slug}\n\nstate: build\nbranch: ${slug}\nbase: main\npr: \nchecked: -\nrow: ${row}\n\n## Rows\n`,
    )
  mapOf(ds(cwd, 'program', 'new', 'p', 'T').out, ['O10', 'O11'])
  const text = ds(cwd, 'program', 'status', 'p').out
  assert.match(text, /Paused \(1\)\n- O10 dossier 2026-11-14-feature · paused: vacation/)
  assert.match(text, /In progress \(1\)\n- O11 dossier 2026-11-14-other/)
  assert.doesNotMatch(text.split('Paused')[0] ?? '', /O10/)
})

test('program: close refuses while a live dossier owns a map line', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 done A dossier 2026-11-14-feature · by hand\n- O11 done A Ship the base · a1b2c3'))
  file(
    join(cwd, '.scratchpad/dossier/2026-11-14-feature/DOSSIER.md'),
    '# feature\n\nstate: build\nbranch: feature\nbase: main\npr: \nchecked: -\nrow: O10\n\n## Rows\n',
  )
  const page = ds(cwd, 'program', 'new', 'p', 'T').out
  mapOf(page, ['O10', 'O11'])
  const before = [file(open), file(page)]
  const refused = ds(cwd, 'program', 'close', 'p', 'Done')
  assert.equal(refused.code, 1)
  assert.match(refused.err, /live dossiers own map lines.*\nO10 feature$/)
  assert.deepEqual([file(open), file(page)], before)
  mapOf(ds(cwd, 'program', 'new', 'q', 'T').out, ['O11'])
  assert.equal(ds(cwd, 'program', 'close', 'q', 'Done').code, 0, 'a live dossier of another line does not block')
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

test('adopt keeps the line title as the plan heading and program status shows it', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 next A Build the core'))
  mapOf(ds(cwd, 'program', 'new', 'p', 'T').out, ['O10'])
  const adopted = ds(cwd, 'new', 'core', '--adopt', 'O10')
  assert.equal(adopted.code, 0, adopted.err)
  assert.match(file(adopted.out), /^# Build the core\n/)
  assert.match(file(open), /^- O10 next A dossier 2026-11-14-core$/m, 'the register line stays')
  assert.match(ds(cwd, 'program', 'status', 'p').out, /In progress \(1\)\n- O10 Build the core · plan/)
  assert.match(file(ds(cwd, 'new', 'plain').out), /^# plain\n/, 'a dossier with no adopted line keeps the slug')
})

test('adopt refuses a wait line that waits on something other than tasks', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 done A Ship the base · a1b2c3\n- O11 wait A Vendor work · waits on a vendor quote\n- O12 wait A Gate · after O10'))
  const before = file(open)
  const refused = ds(cwd, 'new', 'vend', '--adopt', 'O11')
  assert.equal(refused.code, 1)
  assert.match(refused.err, /O11 waits on something other than tasks \(waits on a vendor quote\)/)
  assert.equal(file(open), before)
  assert.equal(ds(cwd, 'new', 'gate', '--adopt', 'O12').code, 0, 'an after list is still allowed')
})

test('program: an agent line closes only through its dossier, a check line closes by hand', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(
    open,
    register(
      [
        '- O10 next A Build the core',
        '- O11 next A Run the audit',
        '- O12 next H Give the go',
        '- O13 done A Old work · a1b2c3',
        '- O14 now A Running work',
        '- O15 next A Not on a map',
      ].join('\n'),
    ),
  )
  const page = ds(cwd, 'program', 'new', 'p', 'T').out
  file(page, file(page).replace('|---|---|---|', '|---|---|---|\n| O10 | core |  |\n| O11 | check |  |\n| O12 |  |  |\n| O13 |  |  |'))
  const before = file(open)
  for (const argv of [
    ['set', 'O10', 'done', 'x'],
    ['done', 'O10', '--cite', 'x'],
  ]) {
    const refused = ds(cwd, ...argv)
    assert.equal(refused.code, 1, argv.join(' '))
    assert.match(refused.err, /O10 is an agent line of a program map; start it with ds new <slug> --adopt O10, drop it, or take it off the map/)
  }
  assert.equal(file(open), before)
  assert.equal(ds(cwd, 'set', 'O11', 'done', 'audited').code, 0, 'a check line closes by hand')
  assert.equal(ds(cwd, 'done', 'O12', '--cite', 'said go').code, 0, 'an operator step closes by hand')
  assert.equal(ds(cwd, 'set', 'O15', 'done', 'x').code, 0, 'a line on no map closes by hand')
  assert.equal(ds(cwd, 'set', 'O10', 'drop', 'not needed').code, 0, 'a drop is allowed')
  assert.equal(ds(cwd, 'set', 'O10', 'next').code, 0)
  assert.equal(ds(cwd, 'new', 'core', '--adopt', 'O10').code, 0)
  assert.match(ds(cwd, 'set', 'O10', 'done', 'x').err, /live dossier core/, 'with a dossier, the live-line refusal takes over')
  assert.match(
    ds(cwd, 'program', 'status', 'p').out,
    /parts done: 1 dossier, 1 step of yours, 1 check[\s\S]*Done \(3\)\n- O11 Run the audit · check · audited\n- O12 Give the go · said go\n- O13 Old work · a1b2c3/,
    'a done line with no dossier stays counted',
  )

  const add = (id: string, ...rest: string[]) => ds(cwd, 'program', 'add', 'p', '--line', id, '--brief', 'Goal. done when it holds', ...rest)
  for (const [id, state] of [
    ['O14', 'now'],
    ['O15', 'done'],
  ]) {
    const refused = add(id ?? '')
    assert.equal(refused.code, 1, id)
    assert.match(refused.err, new RegExp(`${id} is ${state} and has no dossier.*ds new <slug> --adopt ${id}.*--lane check`))
  }
  assert.equal(add('O14', '--lane', 'check').code, 0, 'a check may be running or done')
  assert.equal(add('O15', '--lane', 'check').code, 0)
})

test('program: a ready agent line names the command that starts its dossier', () => {
  const cwd = repo()
  file(join(cwd, '.scratchpad/OPEN-WORK.md'), register('- O10 next A Build the core\n- O11 next A Run the audit\n- O12 next A Build the ui · after O10'))
  const page = ds(cwd, 'program', 'new', 'p', 'T').out
  file(page, file(page).replace('|---|---|---|', '|---|---|---|\n| O10 | core | Core. done when it builds |\n| O11 | check |  |\n| O12 | ui |  |'))
  const text = ds(cwd, 'program', 'status', 'p').out
  assert.match(text, /Next \(2\)\n- O10 Build the core · start: \/dossier:plan, ds new <slug> --adopt O10 · done when it builds\n- O11 Run the audit · check\n/)
  assert.doesNotMatch(text.split('Waiting')[1] ?? '', /start:/, 'a waiting line has no start hint')
  assert.equal(JSON.parse(ds(cwd, 'program', 'status', 'p', '--json').out).programs[0].next, 'O10 Build the core', 'next keeps its form')
})

test('program: pause marks each open line paused and resume gives each its state and tail back', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  const body = [
    '- O10 done A Ship the base · a1b2c3',
    '- O11 now A Running work',
    '- O12 wait H Ask the operator · answer on X',
    '- O13 wait A Plain wait',
    '- O14 wait A Odd tail · after O10; see (a; b) and (c)',
    '- O15 later A Someday · until 2027-01-01',
    '- O16 next H Give the go · after O10',
    '- O17 wait A Held by hand · paused: by the operator',
    '- O18 drop A Old · replaced',
  ]
  file(open, register(body.join('\n')))
  const page = ds(cwd, 'program', 'new', 'p', 'T').out
  mapOf(page, ['O10', 'O11', 'O12', 'O13', 'O14', 'O15', 'O16', 'O17', 'O18'])
  const before = file(open)
  assert.equal(ds(cwd, 'program', 'pause', 'p').code, 2, 'a reason is needed')
  assert.match(ds(cwd, 'program', 'pause', 'nope', 'x').err, /no program nope/)

  const paused = ds(cwd, 'program', 'pause', 'p', 'the', 'vendor', 'is', 'late')
  assert.equal(paused.code, 0, paused.err)
  const text = file(open)
  for (const id of ['O10', 'O15', 'O17', 'O18'])
    assert.equal(text.match(new RegExp(`^- ${id} .*$`, 'm'))?.[0], before.match(new RegExp(`^- ${id} .*$`, 'm'))?.[0], `${id} does not change`)
  assert.match(text, /^- O11 wait A Running work · paused: the vendor is late \(program p; was now\)$/m)
  assert.match(text, /^- O12 wait H Ask the operator · paused: the vendor is late \(program p; was wait · answer on X\)$/m, 'the owner stays')
  assert.match(text, /^- O13 wait A Plain wait · paused: the vendor is late \(program p; was wait\)$/m)
  assert.match(text, /^- O16 wait H Give the go · paused: the vendor is late \(program p; was next · after O10\)$/m)
  const status = ds(cwd, 'program', 'status', 'p').out
  assert.match(status, /Paused \(\d\)/)
  assert.doesNotMatch(status, /Next \(|In progress|Waits on you/)
  assert.match(status, /^p · paused · /)

  const resumed = ds(cwd, 'program', 'resume', 'p')
  assert.equal(resumed.code, 0, resumed.err)
  assert.equal(file(open), before, 'resume gives back each state, owner and tail, byte for byte')
  assert.match(resumed.out, /stays: O17 /, 'a paused tail written by hand stays and is named')
  assert.doesNotMatch(resumed.out, /stays: O1[0-6]/)
  assert.doesNotMatch(ds(cwd, 'program', 'resume', 'p').out, /resumed/, 'a second resume changes nothing')
  assert.equal(file(open), before)

  file(open, before.replace('- O12 wait H Ask the operator · answer on X', `- O12 wait H ${'x'.repeat(81)} · answer on X`))
  const refused = ds(cwd, 'program', 'pause', 'p', 'late')
  assert.equal(refused.code, 1)
  assert.match(refused.err, /O12/)
  assert.match(file(open), /^- O11 now A Running work$/m, 'a refusal leaves no line paused')
})

test('program: a dossier held by a program pause names program resume', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 next A dossier 2026-11-14-feature\n- O11 next A Build part two · after O10'))
  mapOf(ds(cwd, 'program', 'new', 'p', 'T').out, ['O10', 'O11'])
  file(
    join(cwd, '.scratchpad/dossier/2026-11-14-feature/DOSSIER.md'),
    '# feature\n\nstate: build\nbranch: feature\nbase: main\npr: \nchecked: -\nrow: O10\n\n## Rows\n',
  )
  assert.equal(ds(cwd, 'program', 'pause', 'p', 'late').code, 0)
  const handoff = ds(cwd, 'handoff', '--dossier', 'feature').out
  assert.match(handoff, /^held: feature waits on its line O10 .*; resume: ds program resume p$/)
  assert.doesNotMatch(handoff, /ds set/)
  const guarded = ds(cwd, 'next', '--dossier', 'feature')
  assert.equal(guarded.code, 3)
  assert.match(guarded.err, /resumes it with: ds program resume p/)
  assert.match(ds(cwd, 'new', 'again', '--adopt', 'O11').err, /O11 is paused by program p; run ds program resume p/)
  assert.equal(ds(cwd, 'program', 'resume', 'p').code, 0)
  assert.match(ds(cwd, 'handoff', '--dossier', 'feature').out, /^(?!held:)/)
  file(open, file(open).replace(/^- O10 .*$/m, '- O10 wait A dossier 2026-11-14-feature · paused: by hand'))
  assert.match(ds(cwd, 'handoff', '--dossier', 'feature').out, /resume: ds set O10 next --who A$/, 'a hand pause keeps the old hint')
})

test('program: add needs a brief with the result that marks it done', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(open, register('- O10 next A Build the feature'))
  const page = ds(cwd, 'program', 'new', 'p', 'T').out
  const before = [file(open), file(page)]
  for (const argv of [
    ['program', 'add', 'p', 'Build x'],
    ['program', 'add', 'p', 'Build x', '--brief', 'Make x work'],
    ['program', 'add', 'p', 'Build x', '--brief', 'Make x work. done when'],
    ['program', 'add', 'p', 'Give go', '--who', 'H', '--brief', 'Go'],
    ['program', 'add', 'p', '--line', 'O10', '--brief', 'the how: edit a.ts'],
    ['program', 'add', 'p', '--line', 'O10'],
  ]) {
    const refused = ds(cwd, ...argv)
    assert.equal(refused.code, 2, argv.join(' '))
    assert.match(refused.err, /--brief says the goal and the result that marks it done/)
  }
  assert.deepEqual([file(open), file(page)], before, 'a refusal writes nothing')
  assert.equal(ds(cwd, 'program', 'add', 'p', '--line', 'O10', '--brief', 'Feature works. Done when the suite passes').code, 0, 'any case')
  assert.match(
    ds(cwd, 'program', 'status', 'p').out,
    /Next \(1\)\n- O10 Build the feature · start: \/dossier:plan, ds new <slug> --adopt O10 · Done when the suite passes/,
  )
})

const mapOf = (page: string, ids: string[]) =>
  file(page, file(page).replace('|---|---|---|', ['|---|---|---|', ...ids.map((id) => `| ${id} | A | |`)].join('\n')))

test('program: close archives a program whose lines are all done or dropped', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  const home = join(realpathSync(cwd), '.scratchpad/dossier/_programs')
  file(open, register('- O10 done A Ship the base · a1b2c3\n- O11 drop A Old idea · replaced\n- O12 next A Other work'))
  const page = ds(cwd, 'program', 'new', 'p', 'Identity on standards').out
  mapOf(page, ['O10', 'O11'])
  file(join(home, 'p/rulings-1.md'), 'note 1: dropped: no gain\n')
  ds(cwd, 'program', 'new', 'empty', 'Nothing mapped')
  ds(cwd, 'program', 'new', 'keep', 'Still open')
  const live = join(cwd, '.scratchpad/dossier/2026-11-14-feature')
  file(join(live, 'DOSSIER.md'), '# feature\n\nstate: build\nbranch: feature\nbase: main\npr: \nchecked: -\nrow: O12\n\n## Rows\n')
  const before = file(open)
  const text = file(page)

  process.env.CLAUDE_CODE_SESSION_ID = 'closer'
  const done = ds(cwd, 'program', 'close', 'p', 'Shipped', 'the', 'identity', 'work')
  delete process.env.CLAUDE_CODE_SESSION_ID
  assert.equal(existsSync(join(live, '.sessions')), false)
  assert.equal(done.code, 0, done.err)
  assert.equal(done.out, `closed p → ${join(home, '_archive/p')}`)
  assert.equal(existsSync(join(home, 'p')), false)
  assert.equal(
    file(join(home, '_archive/p/PROGRAM.md')),
    text.replace('# Program: Identity on standards\n', '# Program: Identity on standards\n\nclosed: 2026-11-14 Shipped the identity work\n'),
  )
  assert.equal(file(join(home, '_archive/p/rulings-1.md')), 'note 1: dropped: no gain\n')
  assert.equal(file(open), before)
  assert.equal(
    ds(cwd, 'program', 'status').out,
    'empty · active · 0 of 0 parts done · yours 0 · next 0 · waiting 0\nkeep · active · 0 of 0 parts done · yours 0 · next 0 · waiting 0',
  )

  assert.equal(ds(cwd, 'program', 'close', 'empty', 'Nothing to do').code, 0)
  assert.deepEqual(readdirSync(join(home, '_archive')).sort(), ['empty', 'p'])
})

test('program: close refuses an open line, a bad slug and a taken archive', () => {
  const cwd = repo()
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  const home = join(realpathSync(cwd), '.scratchpad/dossier/_programs')
  file(
    open,
    register(
      [
        '- O10 done A Ship the base · a1b2c3',
        '- O11 next A Build it',
        '- O12 now A Running',
        '- O13 wait H Give the go',
        '- O14 later A Someday · until 2027-01-01',
      ].join('\n'),
    ),
  )
  const page = ds(cwd, 'program', 'new', 'p', 'Identity on standards').out
  mapOf(page, ['O10', 'O11', 'O12', 'O13', 'O14', 'O19', 'G1'])
  const before = [file(open), file(page)]

  const refused = ds(cwd, 'program', 'close', 'p', 'Shipped')
  assert.equal(refused.code, 1)
  assert.equal(
    refused.err,
    'ds program close: open lines; finish or drop them first:\n- O11 next A Build it\n- O12 now A Running\n- O13 wait H Give the go\n- O14 later A Someday · until 2027-01-01\n- O19 · not in OPEN-WORK.md\n- G1 · not a line ID',
  )
  for (const [argv, code, why] of [
    [['program', 'close'], 2, /usage/],
    [['program', 'close', 'p'], 2, /usage/],
    [['program', 'close', 'nope', 'Shipped'], 1, /no program nope/],
  ] as const) {
    const done = ds(cwd, ...argv)
    assert.equal(done.code, code, argv.join(' '))
    assert.match(done.err, why)
  }
  assert.deepEqual([file(open), file(page)], before)

  ds(cwd, 'program', 'new', 'q', 'Second try')
  file(join(home, '_archive/q/PROGRAM.md'), '# Program: First try\n')
  const taken = ds(cwd, 'program', 'close', 'q', 'Shipped')
  assert.equal(taken.code, 1)
  assert.match(taken.err, /_archive\/q already exists/)
  assert.equal(existsSync(join(home, 'q/PROGRAM.md')), true)
})
