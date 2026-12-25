import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'vitest'
import { LATER_HEAD } from '../engine/triage.ts'
import { checkedPlan, ds, file, planned, repo, sh } from './kit.ts'

const REGISTER = `# Open work

## Rows

- O10 wait H Approve the deploy
- O11 later A Re-read the spend · until 2026-11-01
- O12 later A Look at the pane again · until 2027-01-01
- O13 later A Port the view · after model-routing
- O14 later A Retry the PR · after pr me/demo#4
- O15 later A Someday maybe
- O16 next A Plain open work

## Notes
`

test('triage lists waiting rows, due and broken deferred rows, and live dossiers', () => {
  const cwd = repo()
  file(join(cwd, '.scratchpad/OPEN-WORK.md'), REGISTER)
  planned(cwd)
  const out = ds(cwd, 'triage').out
  assert.match(out, /Waits on the operator:\n- O10 Approve the deploy \(OPEN-WORK.md; waits on the operator\)\n- O3 Approve the PR \(demo;/)
  assert.match(out, /- O11 Re-read the spend \(OPEN-WORK.md; date 2026-11-01 passed\)/)
  assert.match(out, /- O15 Someday maybe \(OPEN-WORK.md; no trigger in the grammar\)/)
  assert.match(out, /Out of shape:\n- line \d+ - O15 later A Someday maybe/)
  assert.doesNotMatch(out, /O12|O13|O14|O16/)
  assert.match(out, /Live dossiers:\n- demo: plan; 2 next, 1 wait; next O1 Add the b module$/)
  mkdirSync(join(cwd, '.scratchpad/dossier/_archive/2026-11-01-model-routing'), { recursive: true })
  assert.match(ds(cwd, 'triage').out, /O13 Port the view \(OPEN-WORK.md; dossier model-routing closed\)/)
})

test('triage flags a row in progress with no recent worklog line, and a plan changed after its check', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('state: plan', 'state: build'))
  assert.equal(ds(cwd, 'set', 'O1', 'now').code, 0)
  assert.doesNotMatch(ds(cwd, 'triage').out, /no recent work/)
  process.env.DS_TODAY = '2026-11-20'
  assert.match(ds(cwd, 'triage').out, /Now, with no recent work:\n- O1 Add the b module \(demo; no worklog line since 2026-11-14\)/)
  process.env.DS_TODAY = '2026-11-14'
  assert.match(ds(cwd, 'triage').out, /the plan changed since its check/)
})

test('triage writes the later view, but never over a hand-written LATER.md', () => {
  const cwd = repo()
  file(join(cwd, '.scratchpad/OPEN-WORK.md'), REGISTER)
  ds(cwd, 'triage')
  const view = file(join(cwd, '.scratchpad/LATER.md'))
  assert.ok(view.startsWith(LATER_HEAD))
  assert.match(view, /- O12 Look at the pane again · until 2027-01-01/)
  writeFileSync(join(cwd, '.scratchpad/LATER.md'), 'old notes\n')
  ds(cwd, 'triage')
  assert.equal(file(join(cwd, '.scratchpad/LATER.md')), 'old notes\n')
  assert.equal(JSON.parse(ds(cwd, 'triage', '--json').out).wait[0].id, 'O10')
})

test('triage --json names the lines on the map of each live program, and the text stays the same', () => {
  const cwd = repo()
  file(join(cwd, '.scratchpad/OPEN-WORK.md'), REGISTER.replace('- O10', '- O9 next A Small one\n- O10'))
  const mapped = () => JSON.parse(ds(cwd, 'triage', '--json').out).mapped
  const text = () => [ds(cwd, 'triage').out, ds(cwd, 'triage', '--start').out]
  assert.deepEqual(mapped(), [])
  const before = text()

  for (const [slug, ids] of [
    ['one', ['O16', 'O11']],
    ['two', ['O11', 'O10', 'O9']],
  ] as const) {
    const page = ds(cwd, 'program', 'new', slug, slug).out

    for (const id of ids) assert.equal(ds(cwd, 'program', 'add', slug, '--line', id, '--brief', 'Goal. done when it holds').code, 0)
    file(page, file(page).replace('\n\n## Notes', '\n| soon |  | Not a line. done when never |\n\n## Notes'))
  }

  file(
    join(cwd, '.scratchpad/dossier/_programs/_archive/old/PROGRAM.md'),
    '# Program: old\n\n## Map\n\n| line | lane | brief |\n|---|---|---|\n| O12 |  | Old. done when gone |\n',
  )
  assert.deepEqual(mapped(), ['O9', 'O10', 'O11', 'O16'])
  assert.deepEqual(text(), before)
  assert.match(before[1] ?? '', /Later, now due:\n- O11 Re-read the spend/)
})

type Held = { slug: string; state: string; next?: string; hold?: { id: string; state: string; tail: string } }
const liveOf = (cwd: string): Held[] => JSON.parse(ds(cwd, 'triage', '--json').out).live

test('held dossier: a paused own line holds it, keeps its stage, and takes its rows out of the lists', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('- O1 next A', '- O1 now A'))
  ds(cwd, 'set', 'O2', 'wait', 'after O1', '--who', 'H')
  ds(cwd, 'set', 'O100', 'wait', 'paused: after the release', '--who', 'H')
  process.env.DS_TODAY = '2026-11-20'
  const view = JSON.parse(ds(cwd, 'triage', '--json').out)
  process.env.DS_TODAY = '2026-11-14'
  assert.deepEqual(
    view.live.map((d: Held) => [d.slug, d.state, d.next, d.hold]),
    [['demo', 'plan', undefined, { id: 'O100', state: 'wait', tail: 'paused: after the release' }]],
  )
  assert.deepEqual(
    [...view.wait, ...view.blocked, ...view.stale].filter((flag: { where: string }) => flag.where === 'demo'),
    [],
  )
  assert.match(ds(cwd, 'triage').out, /Live dossiers:\n- demo: plan; held: O100 wait \(paused: after the release\); 1 now, 2 wait$/)
  assert.equal(ds(cwd, 'status').out, 'demo · plan · 0/3 · held: O100 wait')
  assert.equal(ds(cwd, 'handoff').out, 'held: demo waits on its line O100 (wait: paused: after the release); resume: ds set O100 next --who A')
  assert.equal(ds(cwd, 'next').code, 3)
})

test('held dossier: a later line or a plain wait line holds it, and a now or next line does not', () => {
  const cwd = repo()
  planned(cwd)
  assert.deepEqual(
    liveOf(cwd).map((d) => [d.hold, d.next]),
    [[undefined, 'O1 Add the b module']],
  )
  ds(cwd, 'set', 'O100', 'now')
  assert.equal(liveOf(cwd)[0]?.hold, undefined)
  ds(cwd, 'set', 'O100', 'later', 'until 2026-12-01')
  assert.deepEqual(liveOf(cwd)[0]?.hold, { id: 'O100', state: 'later', tail: 'until 2026-12-01' })
  ds(cwd, 'set', 'O100', 'wait', 'approve the plan first', '--who', 'H')
  assert.deepEqual(liveOf(cwd)[0]?.hold, { id: 'O100', state: 'wait', tail: 'approve the plan first' })
  assert.equal(liveOf(cwd)[0]?.next, undefined)
  const register = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(register, file(register).replace(/^- O100 .*$/m, '- O100 drop A dossier 2026-11-14-demo · stopped'))
  assert.deepEqual(liveOf(cwd)[0]?.hold, { id: 'O100', state: 'drop', tail: 'stopped' })
})

test('held dossier: a row field that names no register line does not hold it', () => {
  const cwd = repo()
  const path = planned(cwd)
  file(path, file(path).replace('row: O100', 'row: O999'))
  assert.deepEqual(
    liveOf(cwd).map((d) => [d.hold, d.next]),
    [[undefined, 'O1 Add the b module']],
  )
})

test('a quiet repo says so', () => {
  const cwd = repo()
  assert.equal(ds(cwd, 'triage').out, 'Nothing is hanging and no dossier is live.')
  assert.equal(sh(cwd, 'ls .scratchpad'), 'LATER.md')
})

test('triage flags an after tail that names a dropped row, a missing row, or misses the grammar', () => {
  const cwd = repo()
  checkedPlan(cwd)
  ds(cwd, 'anchors')
  ds(cwd, 'set', 'O1', 'wait', 'after O99')
  ds(cwd, 'set', 'O2', 'drop', 'not needed')
  ds(cwd, 'set', 'O3', 'wait', 'after O1 approval')
  file(
    join(cwd, '.scratchpad/OPEN-WORK.md'),
    '# Open work\n\n## Rows\n\n- O50 next A Needs the dropped one · after O2\n- O51 next A Needs a ready one\n\n## Notes\n',
  )
  const shape = JSON.parse(ds(cwd, 'triage', '--json').out).shape as { id: string; why: string }[]
  const why = (id: string) => shape.find((flag) => flag.id === id)?.why
  assert.match(why('O1') ?? '', /after O99: O99 is in no ledger/)
  assert.match(why('O3') ?? '', /after O1 approval: the after tail is out of grammar/)
  assert.match(why('O50') ?? '', /after O2: O2 is dropped/)
  assert.equal(why('O51'), undefined, 'a row with no after tail is not flagged')
  assert.match(ds(cwd, 'triage').out, /Out of shape:\n(- .*\n)*- O1 Add the b module \(demo; after O99: O99 is in no ledger\)/)
  assert.match(ds(cwd, 'handoff').out, /blocked: O1 Add the b module · after O99 \(O99 is in no ledger\)/)
})

const TICKED = 'ticked in Reminders 2026-12-26: check it, then close it'

test('triage puts a now or next line with a ticked tail in its own group, first, in both forms and the JSON', () => {
  const cwd = repo()
  file(
    join(cwd, '.scratchpad/OPEN-WORK.md'),
    REGISTER.replace('- O10', `- O20 next A Renew the domain · ${TICKED}\n- O21 now H Read the report · ${TICKED}\n- O10`),
  )
  const group = [
    'Ticked in Reminders, check and close:',
    `- O20 Renew the domain (OPEN-WORK.md; ${TICKED})`,
    `- O21 Read the report (OPEN-WORK.md; ${TICKED})`,
  ].join('\n')
  for (const out of [ds(cwd, 'triage', '--start').out, ds(cwd, 'triage').out]) assert.ok(out.startsWith(`${group}\n`), out)
  const view = JSON.parse(ds(cwd, 'triage', '--json').out)
  assert.deepEqual(
    view.ticked.map((flag: { id: string }) => flag.id),
    ['O20', 'O21'],
  )
})

test('triage keeps a line out of the ticked group when its tail or state does not ask for it', () => {
  const cwd = repo()
  file(
    join(cwd, '.scratchpad/OPEN-WORK.md'),
    REGISTER.replace('- O10', `- O20 next A Renew the domain · was ${TICKED}\n- O21 wait H Read the report · ${TICKED}\n- O10`),
  )
  for (const out of [ds(cwd, 'triage', '--start').out, ds(cwd, 'triage').out]) assert.doesNotMatch(out, /Ticked in Reminders/)
  assert.deepEqual(JSON.parse(ds(cwd, 'triage', '--json').out).ticked, [])
})

test('ds set moves a later line of either owner to a ticked next line that is in shape', () => {
  const cwd = repo()
  const register = join(cwd, '.scratchpad/OPEN-WORK.md')
  file(register, REGISTER.replace('- O10', '- O20 later H Renew the domain · until 2027-01-01\n- O10'))
  for (const id of ['O20', 'O12']) assert.equal(ds(cwd, 'set', id, 'next', TICKED, '--who', 'A').code, 0)
  assert.match(file(register), new RegExp(`^- O20 next A Renew the domain · ${TICKED}$`, 'm'))
  assert.match(file(register), new RegExp(`^- O12 next A Look at the pane again · ${TICKED}$`, 'm'))
  const view = JSON.parse(ds(cwd, 'triage', '--json').out)
  assert.deepEqual(
    view.shape.filter((flag: { id: string; title: string }) => /O12|O20/.test(`${flag.id} ${flag.title}`)),
    [],
  )
})

test('triage --json gives the owner and the note of each listed task and line, and the text stays the same', () => {
  const cwd = repo()
  const register = join(cwd, '.scratchpad/OPEN-WORK.md')
  const rows = [
    '- O5 next H Close the ticket · ticked in Reminders 2026-11-14: check it',
    '- O6 wait A Ship the page · after O16',
    '- O7 wait H Buy the domain · paused: next month',
    '- O10 wait H Approve the deploy',
    '- O11 later A Re-read the spend · until 2026-11-01',
    '- O16 next A Plain open work',
  ]
  const page = `# Open work\n\n## Rows\n\n${rows.join('\n')}\n\n## Notes\n`
  file(register, page)
  const path = planned(cwd)
  file(path, file(path).replace('### O1\n', '### O3\nRead the diff.\n\n### O1\n'))
  const before = [ds(cwd, 'triage').out, ds(cwd, 'triage', '--start').out]
  const notes =
    '\n### O5\n### O6\n\nAfter the plain work.\n\n- a list item\n\n### O7\nIt costs money.\n### O10\nRun the deploy card.\n\n### O11\nSee the bill.\n\n### Triage\nNot a note.\n'
  file(register, file(register) + notes)
  const view = JSON.parse(ds(cwd, 'triage', '--json').out)
  const detail = (flags: { id: string; who: string; note?: string }[]) => flags.map((f) => [f.id, f.who, f.note])

  assert.deepEqual(detail(view.ticked), [['O5', 'H', undefined]])
  assert.deepEqual(detail(view.wait), [
    ['O5', 'H', undefined],
    ['O10', 'H', 'Run the deploy card.'],
    ['O3', 'H', 'Read the diff.'],
  ])
  assert.deepEqual(detail(view.blocked), [['O6', 'A', 'After the plain work.\n\n- a list item']])
  assert.deepEqual(detail(view.paused), [['O7', 'H', 'It costs money.']])
  assert.deepEqual(detail(view.due), [['O11', 'A', 'See the bill.']])
  assert.equal('note' in view.ticked[0], false)
  assert.deepEqual([ds(cwd, 'triage').out, ds(cwd, 'triage', '--start').out], before)
})
