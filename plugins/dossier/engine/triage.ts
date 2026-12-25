import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { header, noteOf, planReady, rows as dossierRows } from './plan.ts'
import { mapLines, programFile, programs } from './program.ts'
import { type Bad, idNumber, isOpen, isPaused, needs, type Row, ready, type State, scanRows, trigger, type Who, waitsOnOperator } from './rows.ts'
import { run } from './sh.ts'
import {
  archivedNames,
  type Borrowed,
  DATE,
  type Dossier,
  holdOf,
  ledgerFiles,
  liveDossiers,
  read,
  readOr,
  registerFile,
  scratch,
  today,
  worklog,
  write,
} from './store.ts'

export type Flag = { id: string; title: string; where: string; why: string; who?: Who; note?: string }
export type Hold = { id: string; state: string; tail: string }
export type Live = { slug: string; state: string; counts: Record<string, number>; next?: string; hold?: Hold; replan: boolean }
export type Triage = {
  ticked: Flag[]
  wait: Flag[]
  blocked: Flag[]
  paused: Flag[]
  due: Flag[]
  stale: Flag[]
  shape: Flag[]
  live: Live[]
  mapped: string[]
}

const STALE_DAYS = 3
const TICKED = 'ticked in Reminders'
export const LATER_HEAD = '<!-- Written by ds triage from the later lines. Edits here are lost. -->'

function registerRows(root: string): { text: string; rows: (Row & { line: number })[]; bad: Bad[] } {
  const text = readOr(registerFile(root))
  const all = text.split('\n')
  const at = all.findIndex((line) => line.trim() === '## Rows')
  if (at < 0) return { text, rows: [], bad: [] }
  let end = at + 1
  while (end < all.length && !(all[end] ?? '').startsWith('## ')) end += 1
  return { text, ...scanRows(all.slice(at + 1, end).join('\n'), at + 2) }
}

function dossierSource(dossier: Dossier): { text: string; rows: (Row & { line: number })[]; bad: Bad[]; dossier: Dossier } {
  const text = read(dossier.file)
  return { text, ...dossierRows(text), dossier }
}

export function rowStates(root: string): Map<string, State> {
  const states = new Map<string, State>()
  const add = (rows: Row[]): void => {
    for (const row of rows) if (states.get(row.id) !== 'done') states.set(row.id, row.state)
  }
  add(registerRows(root).rows)
  for (const file of ledgerFiles(root)) if (file !== registerFile(root)) add(dossierRows(read(file)).rows)
  return states
}

export function firstReady(rows: Row[], states: ReadonlyMap<string, State>): Row | undefined {
  const pick = (state: State): Row | undefined => rows.find((r) => r.who === 'A' && r.state === state && ready(r, states))
  return pick('now') ?? pick('next')
}

export function stuckCause(row: Row, states: ReadonlyMap<string, State>): string | undefined {
  if (!isOpen(row) || !/^after O\d/.test(row.tail)) return undefined
  const ids = needs(row)
  if (!ids) return 'the after tail is out of grammar: after O<n>[, O<m>]'
  const missing = ids.find((id) => !states.has(id))
  if (missing) return `${missing} is in no ledger`
  const dropped = ids.find((id) => states.get(id) === 'drop')
  return dropped ? `${dropped} is dropped` : undefined
}

export type Queue = { next?: Row; waiting: Row[]; blocked: Row[] }

export function queueOf(rows: Row[], states: ReadonlyMap<string, State>): Queue {
  const next = firstReady(rows, states)
  return {
    ...(next ? { next } : {}),
    waiting: rows.filter((r) => waitsOnOperator(r, states)),
    blocked: rows.filter((r) => isOpen(r) && !ready(r, states)),
  }
}

function daysBetween(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / 86_400_000
}

function prMerged(repo: string, number: number, cwd: string): boolean | undefined {
  if (process.env.DS_NO_NETWORK) return undefined
  const done = run(['gh', 'pr', 'view', String(number), '--repo', repo, '--json', 'state', '--jq', '.state'], cwd, { timeoutMs: 5000 })
  return done.code === 0 ? done.out.trim() === 'MERGED' : undefined
}

export function fired(row: Row, root: string): string | undefined {
  const due = trigger(row.tail)
  if (!due) return 'no trigger in the grammar'
  if (due.kind === 'until') return due.date <= today() ? `date ${due.date} passed` : undefined
  if (due.kind === 'after') return archivedNames(root).some((name) => name.replace(DATE, '') === due.slug) ? `dossier ${due.slug} closed` : undefined
  return prMerged(due.repo, due.number, root) ? `PR ${due.repo}#${due.number} merged` : undefined
}

function lastTouch(lines: string[], id: string): string | undefined {
  const pattern = new RegExp(`\\b${id}\\b`)
  const hit = [...lines].reverse().find((line) => pattern.test(line))
  return hit?.slice(2, 12)
}

function mappedIds(root: string): string[] {
  const named = programs(root).flatMap((slug) => mapLines(read(programFile(root, slug))).map((line) => line.id))

  return [...new Set(named.filter((id) => /^O\d+$/.test(id)))].sort((a, b) => idNumber(a) - idNumber(b))
}

export function triage(root: string, borrowed: Borrowed[] = []): Triage {
  const out: Triage = { ticked: [], wait: [], blocked: [], paused: [], due: [], stale: [], shape: [], live: [], mapped: mappedIds(root) }
  const known = new Map<string, Map<string, State>>()
  const sources: { root: string; where: string; text: string; rows: (Row & { line: number })[]; bad: Bad[]; dossier?: Dossier }[] = [
    { root, where: 'OPEN-WORK.md', ...registerRows(root) },
  ]
  for (const dossier of liveDossiers(root)) sources.push({ root, where: dossier.slug, ...dossierSource(dossier) })
  for (const b of borrowed) sources.push({ root: b.root, where: `${basename(b.root)}/${b.dossier.slug}`, ...dossierSource(b.dossier) })
  for (const source of sources) {
    const states = known.get(source.root) ?? rowStates(source.root)
    known.set(source.root, states)
    const lines = source.dossier ? worklog(source.dossier) : []
    const hold = source.dossier ? holdOf(source.root, source.dossier) : undefined
    for (const bad of source.bad) out.shape.push({ id: `line ${bad.line}`, title: bad.text, where: source.where, why: bad.why })
    for (const row of source.rows) {
      const flag = { id: row.id, title: row.title, where: source.where }
      const waits = row.state === 'wait' || row.who === 'H'
      const detailed = (why: string): Flag => {
        const note = noteOf(source.text, row.id)
        return { ...flag, why, who: row.who, ...(note ? { note } : {}) }
      }
      if (!source.dossier && (row.state === 'now' || row.state === 'next') && row.tail.startsWith(TICKED)) out.ticked.push(detailed(row.tail))
      if (isPaused(row)) out.paused.push(detailed(row.tail))
      else if (!hold && waitsOnOperator(row, states)) out.wait.push(detailed(row.tail || 'waits on the operator'))
      else if (!hold && waits && isOpen(row) && !ready(row, states)) out.blocked.push(detailed(row.tail))
      const stuck = hold ? undefined : stuckCause(row, states)
      if (stuck) out.shape.push({ ...flag, why: `${row.tail}: ${stuck}` })
      if (row.state === 'later') {
        const why = fired(row, source.root)
        if (why) out.due.push(detailed(why))
      }
      if (row.state === 'now' && source.dossier && !hold) {
        const touched = lastTouch(lines, row.id)
        if (!touched || daysBetween(touched, today()) >= STALE_DAYS)
          out.stale.push({ ...flag, why: touched ? `no worklog line since ${touched}` : 'no worklog line' })
      }
    }
    if (source.dossier) {
      const head = header(source.text)
      const counts: Record<string, number> = {}
      for (const row of source.rows) counts[row.state] = (counts[row.state] ?? 0) + 1
      const next = hold ? undefined : firstReady(source.rows, states)
      const replan = head.state !== 'plan' && !planReady(source.text, worklog(source.dossier))
      out.live.push({
        slug: source.dossier.slug,
        state: head.state ?? '?',
        counts,
        ...(next ? { next: `${next.id} ${next.title}` } : {}),
        ...(hold ? { hold: { id: hold.id, state: hold.state, tail: hold.tail } } : {}),
        replan,
      })
    }
  }
  return out
}

export function writeLaterView(root: string): boolean {
  const file = join(scratch(root), 'LATER.md')
  if (existsSync(file) && !read(file).startsWith(LATER_HEAD)) return false
  const later = registerRows(root).rows.filter((row) => row.state === 'later')
  const body = later.map((row) => `- ${row.id} ${row.title} · ${row.tail}`)
  write(file, [LATER_HEAD, '', '# Later', '', ...(body.length ? body : ['None.'])].join('\n'))
  return true
}

function groupOf(out: string[], title: string, flags: Flag[]): void {
  if (!flags.length) return
  out.push(`${title}:`)
  for (const f of flags) out.push(`- ${f.id} ${f.title} (${f.where}; ${f.why})`)
}

const TICKED_GROUP = 'Ticked in Reminders, check and close'

export function renderStart(view: Triage): string {
  const out: string[] = []
  groupOf(out, TICKED_GROUP, view.ticked)
  groupOf(out, 'Later, now due', view.due)
  groupOf(out, 'Out of shape', view.shape)
  const changed = view.live.filter((d) => d.replan)
  if (changed.length) out.push('Plan changed since its check:', ...changed.map((d) => `- ${d.slug}`))
  return out.join('\n')
}

export function render(view: Triage): string {
  const out: string[] = []
  const group = (title: string, flags: Flag[]): void => groupOf(out, title, flags)
  group(TICKED_GROUP, view.ticked)
  group('Waits on the operator', view.wait)
  group('Yours, waiting for other tasks', view.blocked)
  group('Paused', view.paused)
  group('Later, now due', view.due)
  group('Now, with no recent work', view.stale)
  group('Out of shape', view.shape)
  if (view.live.length) {
    out.push('Live dossiers:')
    for (const d of view.live) {
      const counts = Object.entries(d.counts)
        .map(([state, n]) => `${n} ${state}`)
        .join(', ')
      const held = d.hold ? `held: ${d.hold.id} ${d.hold.state}${d.hold.tail ? ` (${d.hold.tail})` : ''}; ` : ''
      out.push(
        `- ${d.slug}: ${d.state}; ${held}${counts || 'no tasks'}${d.next ? `; next ${d.next}` : ''}${d.replan ? '; the plan changed since its check' : ''}`,
      )
    }
  }
  return out.length ? out.join('\n') : 'Nothing is hanging and no dossier is live.'
}
