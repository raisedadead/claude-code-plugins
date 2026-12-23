import { existsSync, mkdirSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { appendRow, header, rows } from '../engine/plan.ts'
import {
  addMapLine,
  CHECK_LANE,
  hasDossier,
  mapLines,
  page,
  pausedBy,
  pausedTail,
  programArchive,
  programFile,
  programs,
  RESULT,
  SLUG,
} from '../engine/program.ts'
import { formatRow, isOpen, isPaused, needs, type Row, type State, waitsOnOperator, type Who } from '../engine/rows.ts'
import { Refusal } from '../engine/sh.ts'
import {
  type Dossier,
  keptDossiers,
  ledgerFiles,
  ledgerRoot,
  liveDossiers,
  now,
  read,
  readOr,
  REGISTER_HEAD,
  registerFile,
  takeId,
  write,
} from '../engine/store.ts'
import { rowStates } from '../engine/triage.ts'
import { statusOf } from './handoff.ts'
import { type Args, checked, flag, setState } from './plan.ts'

const GROUPS = ['Done', 'Dropped', 'In progress', 'Waits on you', 'Next', 'Waiting', 'Paused', 'Later', 'Fix the page'] as const
type Group = (typeof GROUPS)[number]
type Line = { id: string; state?: State; who?: Who; title?: string; tail?: string; lane: string; brief: string; group: Group; slug?: string; name?: string }
type View = {
  slug: string
  state: 'paused' | 'active' | 'finished'
  summary: string
  groups: Map<Group, string[]>
  listed: Line[]
  total: number
  next?: string
}

const offRegister = (id: string): string => `- ${id} · ${/^O\d+$/.test(id) ? 'not in OPEN-WORK.md' : 'not a line ID'}`

function view(root: string, slug: string): View {
  const lines = mapLines(read(programFile(root, slug)))
  const register = rows(readOr(registerFile(root), REGISTER_HEAD)).rows
  const known = new Map<string, Row>()
  const plans = ledgerFiles(root).filter((file) => file !== registerFile(root))
  for (const row of [register, ...plans.map((file) => rows(read(file)).rows)].flat()) if (!known.has(row.id)) known.set(row.id, row)
  const states = rowStates(root)
  const owners = new Map<string, Dossier>(liveDossiers(root).map((d) => [header(read(d.file)).row ?? '', d]))
  const plansByLine = new Map<string, Dossier>()
  for (const d of keptDossiers(root)) {
    const id = header(read(d.file)).row
    if (id && !plansByLine.has(id)) plansByLine.set(id, d)
  }
  const groups = new Map<Group, string[]>(GROUPS.map((name) => [name, []]))
  const listed: Line[] = []
  let next: string | undefined
  for (const line of lines) {
    const row = register.find((r) => r.id === line.id)
    const linked = plansByLine.get(line.id)
    const put = (group: Group, text: string, shown?: Omit<Row, 'id'>): void => {
      groups.get(group)?.push(text)
      listed.push({
        id: line.id,
        ...(shown ? { state: shown.state, who: shown.who, title: shown.title, tail: shown.tail } : {}),
        lane: line.lane,
        brief: line.brief,
        group,
        ...(linked ? { slug: linked.slug, name: linked.name } : {}),
      })
    }
    if (!row) {
      put('Fix the page', offRegister(line.id))
      continue
    }
    const dossier = owners.get(row.id)
    const heading = dossier ? /^# (.+)$/m.exec(read(dossier.file))?.[1]?.trim() : undefined
    const title = heading && heading !== dossier?.slug ? heading : row.title
    const result = row.state === 'done' || row.state === 'drop' ? undefined : RESULT.exec(line.brief)?.[0]
    const item = (...parts: string[]): string =>
      [`- ${row.id} ${title}`, ...(line.lane === CHECK_LANE ? ['check'] : []), ...parts.filter(Boolean), ...(result ? [result] : [])].join(' · ')
    const shown = { ...row, title }
    const after = needs(row)
    const open = (after ?? []).filter((id) => states.get(id) !== 'done')
    if (row.state === 'done') put('Done', item(row.tail), shown)
    else if (row.state === 'drop') put('Dropped', item(row.tail), shown)
    else if (row.state === 'later') put('Later', item(row.tail), shown)
    else if (!after) put('Fix the page', item(`its tail is not after O<N>, O<M>: ${row.tail}`), shown)
    else if (isPaused(row)) put('Paused', item(row.tail), shown)
    else if (dossier) put('In progress', item(statusOf(root, dossier, states).split(' · ').slice(1).join(' · ')), shown)
    else if (open.length) put('Waiting', item(`waits on ${open.map((id) => `${id} ${known.get(id)?.title ?? '(in no ledger file)'}`).join(', ')}`), shown)
    else if (row.state === 'now') put('In progress', item(), shown)
    else if (waitsOnOperator(row, states)) put('Waits on you', item(), shown)
    else {
      put('Next', item(row.who === 'A' && line.lane !== CHECK_LANE ? `start: /dossier:plan, ds new <slug> --adopt ${row.id}` : ''), shown)
      next ??= `${row.id} ${row.title}`
    }
  }
  const count = (name: Group): number => groups.get(name)?.length ?? 0
  const total = lines.length - count('Dropped')
  const ended = count('Done') + count('Dropped')
  const idle = count('Paused') > 0 && count('In progress') + count('Waits on you') + count('Next') === 0
  const state = lines.length > 0 && ended === lines.length ? 'finished' : idle ? 'paused' : 'active'
  const finished = listed.filter(({ group }) => group === 'Done')
  const kind = ({ lane, who }: Line): string => (lane === CHECK_LANE ? 'check' : who === 'H' ? 'step of yours' : 'dossier')
  const kinds = [
    ['dossier', 'dossiers'],
    ['step of yours', 'steps of yours'],
    ['check', 'checks'],
  ].flatMap(([one, many]) => {
    const n = finished.filter((line) => kind(line) === one).length
    return n ? [`${n} ${n === 1 ? one : many}`] : []
  })
  const progress = `${count('Done')} of ${total} parts done${kinds.length ? `: ${kinds.join(', ')}` : ''}`
  const summary = `${slug} · ${state} · ${progress} · yours ${count('Waits on you')} · next ${count('Next')} · waiting ${count('Waiting')}`
  return { slug, state, summary, groups, listed, total, next }
}

function render({ summary, groups }: View): string {
  return [
    summary,
    ...GROUPS.flatMap((name) => (groups.get(name)?.length ? ['', `${name} (${groups.get(name)?.length})`, ...(groups.get(name) ?? [])] : [])),
  ].join('\n')
}

function entry({ slug, state, groups, total, next }: View): object {
  const count = (name: Group): number => groups.get(name)?.length ?? 0
  return {
    slug,
    state,
    done: count('Done'),
    total,
    yours: count('Waits on you'),
    ready: count('Next'),
    blocked: count('Waiting'),
    ...(next ? { next } : {}),
  }
}

export function cmdProgramStatus(cwd: string, args: Args): string {
  const root = ledgerRoot(cwd)
  const all = programs(root)
  const slug = args._[0]
  if (slug !== undefined && !all.includes(slug)) throw new Refusal(`no program ${slug}; programs: ${all.join(', ') || 'none'}`)
  if (args.flags.json) {
    if (slug === undefined) return JSON.stringify({ programs: all.map((name) => entry(view(root, name))) })
    const one = view(root, slug)
    return JSON.stringify({ programs: [{ ...entry(one), lines: one.listed }] })
  }
  const pick = slug ?? (all.length === 1 ? all[0] : undefined)
  if (pick) return render(view(root, pick))
  if (!all.length) return 'no program in this ledger; start one with ds program new <slug> "<title>"'
  return all.map((name) => view(root, name).summary).join('\n')
}

const ADD_USAGE =
  'usage: ds program add <slug> "<title>" [--after O1,O2] [--who A|H] [--lane L] --brief "<goal>, because <reason>. done when <result>", or ds program add <slug> --line O<N> [--lane L] --brief "<goal>, because <reason>. done when <result>"'

function requireResult(brief: string): void {
  if (!RESULT.test(brief))
    throw new Refusal(
      '--brief says the goal and the result that marks it done: "<goal>, because <reason>. done when <result that can be measured>"; the how goes in the dossier',
      2,
    )
}

export function cmdProgramNew(cwd: string, args: Args): string {
  const [slug = '', ...words] = args._
  const title = words.join(' ').trim()
  if (!SLUG.test(slug) || !title) throw new Refusal('usage: ds program new <slug> "<title>" (slug: lower case, digits and dashes, up to 40 characters)', 2)
  const path = programFile(ledgerRoot(cwd), slug)
  if (existsSync(path)) throw new Refusal(`program ${slug} already exists: ${path}`)
  write(path, page(title))
  return path
}

function afterTail(value: string | undefined): string {
  if (value === undefined) return ''
  const ids = value.split(',').map((id) => id.trim())
  if (!ids.every((id) => /^O\d+$/.test(id))) throw new Refusal('--after takes line IDs: --after O1,O2', 2)
  return `after ${ids.join(', ')}`
}

export function cmdProgramAdd(cwd: string, args: Args): string {
  const [slug = '', ...words] = args._
  const title = words.join(' ').trim()
  const id = flag(args, 'line')
  const bad = id === undefined ? !title : title || !/^O\d+$/.test(id) || args.flags.after !== undefined || args.flags.who !== undefined
  if (bad) throw new Refusal(ADD_USAGE, 2)
  const root = ledgerRoot(cwd)
  const brief = flag(args, 'brief') ?? ''
  const path = programFile(root, slug)
  if (!SLUG.test(slug) || !existsSync(path)) throw new Refusal(`no program ${slug}; start one with ds program new <slug> "<title>"`)
  const register = readOr(registerFile(root), REGISTER_HEAD)
  const text = read(path)
  let row: Row
  if (id !== undefined) {
    const found = rows(register).rows.find((r) => r.id === id)
    if (!found) throw new Refusal(`no line ${id} in OPEN-WORK.md`)
    if (mapLines(text).some((line) => line.id === id)) throw new Refusal(`${id} is already on the map of ${slug}`)
    if (found.who === 'A' && (found.state === 'done' || found.state === 'now') && flag(args, 'lane') !== CHECK_LANE && !hasDossier(root, id))
      throw new Refusal(
        `${id} is ${found.state} and has no dossier; a part that an agent does finishes through its dossier: start it with ds new <slug> --adopt ${id} first, or map a check with --lane ${CHECK_LANE}`,
      )
    requireResult(brief)
    row = found
  } else {
    const who = (flag(args, 'who') ?? 'A') as Who
    if (who !== 'A' && who !== 'H') throw new Refusal('who must be A or H', 2)
    const draft = checked({ id: 'O0', state: 'next', who, title, tail: afterTail(flag(args, 'after')) })
    requireResult(brief)
    row = { ...draft, id: takeId(root) }
    write(registerFile(root), appendRow(register, formatRow(row)))
  }
  write(path, addMapLine(text, { id: row.id, lane: flag(args, 'lane') ?? '', brief }))
  return formatRow(row)
}

function pageOf(cwd: string, slug: string): { root: string; ids: string[]; register: Row[] } {
  const root = ledgerRoot(cwd)
  const path = programFile(root, slug)
  if (!SLUG.test(slug) || !existsSync(path)) throw new Refusal(`no program ${slug}; programs: ${programs(root).join(', ') || 'none'}`)
  return { root, ids: mapLines(read(path)).map(({ id }) => id), register: rows(readOr(registerFile(root), REGISTER_HEAD)).rows }
}

function settle(moves: { row: Row; to: Row }[], verb: string): void {
  const errors = moves.flatMap(({ row, to }) => {
    try {
      checked(to)
      return []
    } catch (error) {
      return error instanceof Refusal ? [`${row.id}: ${error.message}`] : [String(error)]
    }
  })
  if (errors.length) throw new Refusal(`nothing ${verb}; fix these lines first:\n${errors.join('\n')}`)
}

export function cmdProgramPause(cwd: string, args: Args): string {
  const [slug = '', ...words] = args._
  const reason = words.join(' ').trim()
  if (!slug || !reason) throw new Refusal('usage: ds program pause <slug> "<reason>"', 2)
  const { root, ids, register } = pageOf(cwd, slug)
  const moves = register
    .filter((row) => ids.includes(row.id) && isOpen(row))
    .map((row) => ({ row, to: { ...row, state: 'wait' as const, tail: pausedTail(slug, reason, row) } }))
  settle(moves, 'paused')
  for (const { row, to } of moves) setState(root, row.id, to.state, to.tail)
  return moves.length ? moves.map(({ row }) => `paused ${row.id} ${row.title}`).join('\n') : `nothing to pause: no open line on the map of ${slug}`
}

export function cmdProgramResume(cwd: string, args: Args): string {
  const slug = args._[0] ?? ''
  if (!slug || args._.length > 1) throw new Refusal('usage: ds program resume <slug>', 2)
  const { root, ids, register } = pageOf(cwd, slug)
  const held = register.filter((row) => ids.includes(row.id) && isPaused(row))
  const mine = held.flatMap((row) => {
    const by = pausedBy(row.tail)
    return by?.slug === slug ? [{ row, to: { ...row, state: by.was.state, tail: by.was.tail } }] : []
  })
  settle(mine, 'resumed')
  for (const { row, to } of mine) setState(root, row.id, to.state, to.tail, row.who)
  const out = mine.map(({ row, to }) => `resumed ${row.id} ${to.state} ${row.who} ${row.title}`)
  const stays = held
    .filter((row) => !mine.some((m) => m.row.id === row.id))
    .map((row) => `stays: ${row.id} ${row.title} · ${row.tail} (not paused by ds program pause ${slug}; resume it with ds set ${row.id} next --who A)`)
  return [...out, ...stays].join('\n') || `nothing to resume: no line of ${slug} is paused`
}

export function cmdProgramClose(cwd: string, args: Args): string {
  const [slug = '', ...words] = args._
  const line = words.join(' ').trim()
  if (!slug || !line) throw new Refusal('usage: ds program close <slug> "<one line>"', 2)
  const root = ledgerRoot(cwd)
  const path = programFile(root, slug)
  if (!SLUG.test(slug) || !existsSync(path)) throw new Refusal(`no program ${slug}; programs: ${programs(root).join(', ') || 'none'}`)
  const register = rows(readOr(registerFile(root), REGISTER_HEAD)).rows
  const text = read(path)
  const open = mapLines(text).flatMap(({ id }) => {
    const row = register.find((r) => r.id === id)
    if (!row) return [offRegister(id)]
    return row.state === 'done' || row.state === 'drop' ? [] : [formatRow(row)]
  })
  if (open.length) throw new Refusal(`open lines; finish or drop them first:\n${open.join('\n')}`)
  const mapped = new Set(mapLines(text).map(({ id }) => id))
  const live = liveDossiers(root).filter((d) => mapped.has(header(read(d.file)).row ?? ''))
  if (live.length)
    throw new Refusal(`live dossiers own map lines; close them first with ds close:\n${live.map((d) => `${header(read(d.file)).row} ${d.slug}`).join('\n')}`)
  const target = programArchive(root, slug)
  if (existsSync(target)) throw new Refusal(`${target} already exists`)
  const closed = `closed: ${now().slice(0, 10)} ${line}`
  const title = /^# Program: .*\n/m
  mkdirSync(dirname(target), { recursive: true })
  renameSync(dirname(path), target)
  write(join(target, 'PROGRAM.md'), title.test(text) ? text.replace(title, (head) => `${head}\n${closed}\n`) : `${closed}\n\n${text}`)
  return `closed ${slug} → ${target}`
}
