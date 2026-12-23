import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'vitest'
import { formatRow, parseRow, scanRows, shapeErrors, trigger } from '../engine/rows.ts'
import { setRow } from '../engine/plan.ts'
import { ds, file, planned, repo } from './kit.ts'

const PAUSE_ERROR = /names paused but does not start with it/

test('pause not first: an open row whose tail names paused anywhere but the start is out of shape', () => {
  for (const line of [
    '- O309 wait H Apply the access list · gate H3; paused until after the K3s move',
    '- O2 next A Build it · Paused until Monday',
    '- O3 now A Build it · after O1; paused for now',
    '- O4 next A Build it · paused: a next row is not a pause',
  ]) {
    const row = parseRow(line)
    assert.ok(row, line)
    assert.ok(
      shapeErrors(row).some((why) => PAUSE_ERROR.test(why)),
      line,
    )
  }
})

test('pause not first: a pause written first, a word that only contains paused, and closed or later rows pass', () => {
  for (const line of [
    '- O7 wait H Ask about X · paused: back after the incident',
    '- O10 wait H Hold it · Paused',
    '- O9 wait H Rename it · pausedness is not a pause',
    '- O11 done A Ship it · 3f2a9c1, the paused rows carried over',
    '- O12 drop A Port it · paused for good',
    '- O13 later H Look again · until 2026-12-01',
  ]) {
    const row = parseRow(line)
    assert.ok(row, line)
    assert.deepEqual(
      shapeErrors(row).filter((why) => PAUSE_ERROR.test(why)),
      [],
      line,
    )
  }
})

test('pause not first: ds set refuses the row, and ds triage lists a hand-written one as out of shape', () => {
  const cwd = repo()
  const register = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(register, '# Open work\n\n## Rows\n\n- O7 next H t\n- O8 wait H u · gate H3; paused until later\n')
  const refused = ds(cwd, 'set', 'O7', 'wait', 'gate H3; paused until later')
  assert.equal(refused.code, 1)
  assert.match(refused.err, PAUSE_ERROR)
  assert.match(file(register), /^- O7 next H t$/m)
  assert.equal(ds(cwd, 'set', 'O7', 'wait', 'paused: gate H3').code, 0)
  const shape = JSON.parse(ds(cwd, 'triage', '--json').out).shape as { id: string; title: string; why: string }[]
  assert.deepEqual(
    shape.filter((flag) => PAUSE_ERROR.test(flag.why)).map((flag) => flag.title.slice(0, 5)),
    ['- O8 '],
  )
})

test('setRow: set changes the row line, not an ID-led line in another section', () => {
  const cwd = repo()
  const path = planned(cwd)
  const edge = '- O1 passes because b exists → O1'
  const copy = '- O2 done A Old copy · abc'
  file(path, file(path).replace('- b exists already → b-exists', `- b exists already → b-exists\n${edge}\n${copy}`).replace('state: plan', 'state: build'))
  assert.equal(ds(cwd, 'set', 'O1', 'now').code, 0)
  assert.equal(ds(cwd, 'set', 'O2', 'now').code, 0)
  const plan = file(path)
  assert.ok(plan.includes(`${edge}\n${copy}\n`))
  assert.match(plan, /## Rows\n\n- O1 now A Add the b module\n- O2 now A Add the c module\n/)

  const register = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(register, '# Open work\n\n- O50 next A Loose work\n')
  assert.equal(ds(cwd, 'set', 'O50', 'wait').code, 0)
  assert.match(file(register), /^- O50 wait A Loose work$/m)
  const loose = { id: 'O50', state: 'wait', who: 'A', title: 'Loose work', tail: '' } as const
  assert.equal(setRow(file(register), loose, '- O50 now A Loose work'), '# Open work\n\n- O50 now A Loose work\n')
})

test('a row reads and writes back the same', () => {
  for (const line of [
    '- O193 next A Remove the review gate',
    '- O196 done A Drop the claim check · 3f2a9c1',
    '- O195 later H Re-read the spend · until 2026-12-01',
  ]) {
    const row = parseRow(line)
    assert.ok(row)
    assert.equal(formatRow(row), line)
  }
})

test('the later tail grammar reads dates, dossiers and PRs, and nothing else', () => {
  assert.deepEqual(trigger('until 2026-12-01'), { kind: 'until', date: '2026-12-01' })
  assert.deepEqual(trigger('after model-routing'), { kind: 'after', slug: 'model-routing' })
  assert.deepEqual(trigger('after pr raisedadead/dotfiles#12'), { kind: 'pr', repo: 'raisedadead/dotfiles', number: 12 })
  for (const tail of ['someday', 'until next week', 'after the review', '']) assert.equal(trigger(tail), undefined)
})

test('a row out of shape is named with its reason', () => {
  const long = parseRow(`- O1 next A ${'x'.repeat(81)}`)
  assert.ok(long)
  assert.match(shapeErrors(long).join(), /over 80/)
  assert.match(shapeErrors(parseRow('- O1 next A Fix **this**')!).join(), /bold or code/)
  assert.match(shapeErrors(parseRow('- O1 next A Port what T4 did')!).join(), /another ID/)
  assert.match(shapeErrors(parseRow('- O1 later A Look again · someday')!).join(), /needs a tail/)
  assert.match(shapeErrors(parseRow('- O1 drop A Old idea')!).join(), /reason/)
  assert.deepEqual(shapeErrors(parseRow('- O1 drop A Old idea · replaced by a new row')!), [])
})

test('a scan reports lines that are not rows, and keeps the good ones', () => {
  const { rows, bad } = scanRows('- O1 next A Good\n- O2 maybe A Bad state\nprose\n', 10)
  assert.deepEqual(
    rows.map((r) => r.id),
    ['O1'],
  )
  assert.deepEqual(
    bad.map((b) => [b.line, b.why.slice(0, 18)]),
    [
      [11, 'the line is out of'],
      [12, 'not a task or line'],
    ],
  )
})

test('a dossier row in a planned commit closes only through verify', () => {
  const cwd = repo()
  const plan = planned(cwd)
  const open = join(cwd, '.scratchpad/OPEN-WORK.md')
  const loose = ds(cwd, 'add', 'Loose work', '--register').out.split(' ')[1] ?? ''
  const before = [file(plan), file(open)]
  for (const argv of [
    ['set', 'O1', 'done', 'built'],
    ['done', 'O2', '--cite', 'decided'],
  ]) {
    const refused = ds(cwd, ...argv)
    assert.equal(refused.code, 1, argv.join(' '))
    assert.equal(refused.err, `ds ${argv[0]}: ${argv[1]} is in a planned commit; close it with ds verify ${argv[1]}, then ds done ${argv[1]}`)
    assert.deepEqual([file(plan), file(open)], before, argv.join(' '))
  }
  assert.equal(ds(cwd, 'set', 'O3', 'done', 'approved').code, 0)
  assert.equal(ds(cwd, 'set', 'O3', 'wait').code, 0)
  assert.match(ds(cwd, 'done', 'O3', '--cite', 'approved').out, /^- O3 done H Approve the PR · approved$/)
  assert.match(ds(cwd, 'set', loose, 'done', 'shipped').out, / done A Loose work · shipped$/)
  for (const [state, tail] of [
    ['wait', 'moved'],
    ['later', 'until 2027-01-01'],
    ['drop', 'moved'],
  ]) {
    assert.equal(ds(cwd, 'set', 'O1', state ?? '', tail ?? '').code, 0, state)
  }
})

test('a title with " · " is out of shape, so ds add refuses it', () => {
  const cwd = repo()
  const refused = ds(cwd, 'add', 'Fix a · b', '--register')
  assert.equal(refused.code, 1)
  assert.match(refused.err, /title has " · "/)
  assert.equal(ds(cwd, 'add', 'Fix a, b', '--register').code, 0)
})
