import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { sameBranch, shippedName } from './branch.ts'
import { header, rows, setHeader } from './plan.ts'
import { idNumber, type Row } from './rows.ts'
import { sessionId } from './session.ts'
import { gitTry, Refusal } from './sh.ts'

export type Dossier = { dir: string; name: string; slug: string; file: string }

export const DATE = /^\d{4}-\d{2}-\d{2}-/
export const REGISTER_HEAD = [
  '# Open work',
  '',
  'This file is the register of open work. Each line is one piece of work:',
  '',
  '`- O<N> <now|next|wait|later|done|drop> <A|H> <title> · <tail>`',
  '',
  '- `now`: someone works on it.',
  '- `next`: it can start.',
  '- `wait`: it needs the operator, a task or an event first.',
  '- `later`: it comes back on a date or after a named event.',
  '- `done`: finished.',
  '- `drop`: cancelled.',
  '- `A` is an agent. `H` is the operator.',
  '- A paused line is `wait`, with a tail that starts with `paused`. It keeps its owner.',
  '- A `later` line needs a tail: `until <YYYY-MM-DD>`, `after <dossier-slug>` or `after pr <owner/repo>#<n>`.',
  '- The line of a dossier is the line whose ID the `row:` field of its DOSSIER.md header names.',
  '- To make a new ID by hand, use one more than the highest O number in this file and in every DOSSIER.md under `.scratchpad/dossier/`, live or archived.',
  '',
  '## Rows',
  '',
  '## Notes',
  '',
].join('\n')

export function today(): string {
  return (process.env.DS_TODAY ?? new Date().toISOString()).slice(0, 10)
}

export function tomorrow(): string {
  return new Date(Date.parse(`${today()}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)
}

export function now(): string {
  return process.env.DS_NOW ?? new Date().toISOString().slice(0, 16).replace('T', ' ')
}

export function workTree(cwd: string): string {
  const done = gitTry(cwd, 'rev-parse', '--show-toplevel')
  if (done.code !== 0) throw new Refusal('not inside a git repository')
  return done.out.trim()
}

export function ledgerRoot(cwd: string): string {
  if (process.env.DS_ROOT) return process.env.DS_ROOT
  const done = gitTry(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir')
  if (done.code !== 0) throw new Refusal('not inside a git repository')
  const common = done.out.trim()
  return basename(common) === '.git' ? dirname(common) : workTree(cwd)
}

export const scratch = (root: string): string => join(root, '.scratchpad')
export const dossierHome = (root: string): string => join(scratch(root), 'dossier')
export const registerFile = (root: string): string => join(scratch(root), 'OPEN-WORK.md')

export function read(path: string): string {
  return readFileSync(path, 'utf8')
}

export function readOr(path: string, fallback = ''): string {
  return existsSync(path) ? read(path) : fallback
}

export function write(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, text.endsWith('\n') ? text : `${text}\n`)
  renameSync(tmp, path)
}

const SESSION_ID = /^[\w-]{1,80}$/

const sessionsFile = (dossier: Dossier): string => join(dossier.dir, '.sessions')

export function ownLine(root: string, dossier: Dossier): Row | undefined {
  const own = header(read(dossier.file)).row
  if (!own) return undefined
  return rows(readOr(registerFile(root), REGISTER_HEAD)).rows.find((r) => r.id === own)
}

export function holdOf(root: string, dossier: Dossier): Row | undefined {
  const line = ownLine(root, dossier)
  return line && line.state !== 'now' && line.state !== 'next' ? line : undefined
}

export function sessionsOf(dossier: Dossier): string[] {
  return readOr(sessionsFile(dossier))
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
}

const pinFile = (id: string): string => join(stateDir(), 'sessions', id)

export function pinOf(id: string): string | undefined {
  if (!SESSION_ID.test(id)) return undefined
  return readOr(pinFile(id)).split('\n')[0]?.trim() || undefined
}

export function pinSession(dossier: Dossier): void {
  const id = sessionId(process.env)
  if (!SESSION_ID.test(id)) return
  write(pinFile(id), realpathSync(dossier.dir))
  if (!sessionsOf(dossier).includes(id)) appendFileSync(sessionsFile(dossier), `${id}\n`)
}

export function moveClosedPin(root: string, closed: string): void {
  const id = sessionId(process.env)
  if (pinOf(id) !== closed) return
  const lastLine = (dossier: Dossier): string => worklog(dossier).at(-1)?.slice(2, 18) ?? ''
  const next = liveDossiers(root)
    .filter((d) => sessionsOf(d).includes(id) && !holdOf(root, d))
    .sort((a, b) => lastLine(a).localeCompare(lastLine(b)))
    .at(-1)
  if (next) pinSession(next)
  else rmSync(pinFile(id), { force: true })
}

export function carryPin(from: string, to: string): string | undefined {
  for (const id of [from, to]) if (!SESSION_ID.test(id)) throw new Refusal(`not a session id: ${id}`, 2)
  const dir = pinOf(from)
  if (!dir || !existsSync(join(dir, 'DOSSIER.md'))) return undefined
  write(pinFile(to), dir)
  const dossier = asDossier(dir)
  if (!sessionsOf(dossier).includes(to)) appendFileSync(sessionsFile(dossier), `${to}\n`)
  return dir
}

function pinnedDossier(live: Dossier[]): Dossier | undefined {
  const dir = pinOf(sessionId(process.env))
  return dir ? live.find((d) => realpathSync(d.dir) === dir) : undefined
}

export function asDossier(dir: string): Dossier {
  const name = basename(dir)
  return { dir, name, slug: name.replace(DATE, ''), file: join(dir, 'DOSSIER.md') }
}

function dossiersIn(home: string): Dossier[] {
  if (!existsSync(home)) return []
  return readdirSync(home, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && DATE.test(entry.name))
    .map((entry) => asDossier(join(home, entry.name)))
    .filter((d) => existsSync(d.file))
    .sort((a, b) => a.name.localeCompare(b.name))
}

export function liveDossiers(root: string): Dossier[] {
  return dossiersIn(dossierHome(root)).filter((d) => header(read(d.file)).state !== 'done')
}

export type Kept = Dossier & { archived: boolean }

export function keptDossiers(root: string): Kept[] {
  const home = dossierHome(root)
  const open = dossiersIn(home).map((d) => ({ ...d, archived: false }))
  const closed = dossiersIn(join(home, '_archive')).map((d) => ({ ...d, archived: true }))
  const live = new Set(liveDossiers(root).map((d) => d.dir))
  const rest = [...open.filter((d) => !live.has(d.dir)), ...closed].sort((a, b) => b.name.localeCompare(a.name))
  return [...open.filter((d) => live.has(d.dir)), ...rest]
}

export type Borrowed = { root: string; dossier: Dossier }

function unlessAbsent<T>(absent: readonly string[], probe: () => T): T | undefined {
  try {
    return probe()
  } catch (error) {
    if (error instanceof Error && 'code' in error && absent.includes(String(error.code))) return undefined
    throw error
  }
}

export function requireReadableLedger(root: string, absent: readonly string[] = ['ENOENT']): void {
  const readIfThere = (path: string) => unlessAbsent(absent, () => read(path))
  const home = dossierHome(root)
  for (const entry of unlessAbsent(absent, () => readdirSync(home, { withFileTypes: true })) ?? [])
    if (entry.isDirectory() && DATE.test(entry.name)) readIfThere(join(home, entry.name, 'DOSSIER.md'))
  readIfThere(registerFile(root))
}

function localBranches(cwd: string): string[] {
  const held = gitTry(cwd, 'for-each-ref', '--format=%(refname:short)', 'refs/heads')
  return held.code === 0 ? held.out.split('\n').filter(Boolean) : []
}

export function claimsBranch(dossier: Dossier, branch: string): boolean {
  const own = header(read(dossier.file)).branch
  return Boolean(own) && (sameBranch(own ?? '', branch) || branch.startsWith(`${own}-lane-`))
}

const livesElsewhere = (other: string, dossier: Dossier): boolean =>
  gitTry(other, 'rev-parse', '--verify', '--quiet', `refs/heads/${header(read(dossier.file)).branch}`).code !== 0

export function borrowedHere(cwd: string): Borrowed[] {
  const sessions = join(stateDir(), 'sessions')
  if (!existsSync(sessions)) return []
  const branches = localBranches(cwd)
  if (!branches.length) return []
  const root = attempt(() => realpathSync(ledgerRoot(cwd)))
  if (!root) return []
  const found: Borrowed[] = []
  try {
    const dirs = new Set(readdirSync(sessions).map((id) => attempt(() => pinOf(id))))
    for (const dir of dirs) {
      const hit = dir ? attempt(() => borrowedFrom(root, dir, branches)) : undefined
      if (hit) found.push(hit)
    }
  } catch {
    return found
  }
  return found
}

export function borrowedForBranch(cwd: string, branch: string): Borrowed[] {
  if (!localBranches(cwd).includes(branch)) return []
  const root = realpathSync(ledgerRoot(cwd))
  const sessions = join(stateDir(), 'sessions')
  const failures: unknown[] = []
  const ledgers = new Set<string>()
  const found: Borrowed[] = []
  const keep = (probe: () => void): void => {
    try {
      probe()
    } catch (error) {
      failures.push(error)
    }
  }
  for (const id of unlessAbsent(['ENOENT'], () => readdirSync(sessions)) ?? []) {
    keep(() => {
      const pin = unlessAbsent(['ENOENT', 'EISDIR'], () => read(join(sessions, id)))
      const home = resolve(pin?.split('\n')[0] ?? '', '..')
      if (basename(home) === 'dossier' && basename(dirname(home)) === '.scratchpad') ledgers.add(resolve(home, '..', '..'))
    })
  }
  ledgers.delete(root)
  for (const other of ledgers) {
    keep(() => {
      requireReadableLedger(other, ['ENOENT', 'ENOTDIR'])
      for (const dossier of liveDossiers(other)) if (claimsBranch(dossier, branch) && livesElsewhere(other, dossier)) found.push({ root: other, dossier })
    })
  }
  if (!found.length && failures.length) throw failures[0]
  return found
}

function attempt<T>(probe: () => T): T | undefined {
  try {
    return probe()
  } catch {
    return undefined
  }
}

function borrowedFrom(root: string, dir: string, branches: string[]): Borrowed | undefined {
  const other = resolve(dir, '..', '..', '..')
  if (other === root) return undefined
  const dossier = liveDossiers(other).find((d) => d.dir === dir)
  if (!dossier || !branches.some((b) => claimsBranch(dossier, b)) || !livesElsewhere(other, dossier)) return undefined
  return { root: other, dossier }
}

export function archivedNames(root: string): string[] {
  const home = join(dossierHome(root), '_archive')
  return existsSync(home) ? readdirSync(home) : []
}

export function currentBranch(cwd: string): string {
  const done = gitTry(cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD')
  return done.code === 0 ? done.out.trim() : ''
}

export function renamedByShip(cwd: string, own: string): string | undefined {
  const next = shippedName(own)
  if (next === own || gitTry(cwd, 'rev-parse', '--verify', '--quiet', `refs/heads/${own}`).code === 0) return undefined
  const moves = gitTry(cwd, 'reflog', 'show', '--format=%gs', `refs/heads/${next}`).out.split('\n')
  return moves.includes(`Branch: renamed refs/heads/${own} to refs/heads/${next}`) ? next : undefined
}

function followShipRename(cwd: string, dossier: Dossier): void {
  const text = read(dossier.file)
  const own = header(text).branch ?? ''
  const next = renamedByShip(cwd, own)
  if (!next) return
  write(dossier.file, setHeader(text, 'branch', next))
  log(dossier, `branch ${own} -> ${next}`)
}

export function resolveDossier(cwd: string, wanted?: string): Dossier {
  const root = ledgerRoot(cwd)
  const live = liveDossiers(root)
  for (const dossier of live) followShipRename(cwd, dossier)
  return pickLive(cwd, live, wanted ?? process.env.DS_DOSSIER)
}

export function pickLive(cwd: string, live: Dossier[], pick?: string, same = (own: string, branch: string): boolean => own === branch): Dossier {
  if (pick) {
    const found = live.find((d) => d.name === pick || d.slug === pick)
    if (!found) throw new Refusal(`no live dossier named ${pick}; live: ${live.map((d) => d.slug).join(', ') || 'none'}`)
    return found
  }
  const branch = currentBranch(cwd)
  const byBranch = live.filter((d) => {
    const own = header(read(d.file)).branch
    return own && (same(own, branch) || branch.startsWith(`${own}-lane-`))
  })
  if (byBranch.length === 1 && byBranch[0]) return byBranch[0]
  const pinned = pinnedDossier(live)
  if (pinned) return pinned
  if (live.length === 1 && live[0]) return live[0]
  if (!live.length) throw new Refusal('no live dossier; start one with ds new <slug>')
  throw new Refusal(`more than one live dossier; name one with --dossier: ${live.map((d) => d.slug).join(', ')}`)
}

export function worklogFile(dossier: Dossier): string {
  return join(dossier.dir, 'worklog.md')
}

export function log(dossier: Dossier, line: string): void {
  const path = worklogFile(dossier)
  const before = readOr(path, `# Worklog: ${dossier.slug}\n\n`)
  write(path, `${before.trimEnd()}\n- ${now()} ${line.replace(/\n/g, ' ')}`)
}

export function worklog(dossier: Dossier): string[] {
  return readOr(worklogFile(dossier))
    .split('\n')
    .filter((line) => line.startsWith('- '))
}

const stateDir = (): string => process.env.DS_STATE_DIR ?? join(homedir(), '.local', 'state', 'ds')

export function ledgerFiles(root: string): string[] {
  const files = [registerFile(root)]
  const home = dossierHome(root)
  for (const base of [home, join(home, '_archive')]) {
    if (!existsSync(base)) continue
    for (const name of readdirSync(base)) files.push(join(base, name, 'DOSSIER.md'))
  }
  return files.filter((file) => existsSync(file))
}

export function highestId(root: string): number {
  let high = 0
  for (const file of ledgerFiles(root)) for (const id of read(file).match(/\bO\d+\b/g) ?? []) high = Math.max(high, idNumber(id))
  return high
}

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

export function nextIds(root: string, count: number, floor = 1): string[] {
  const stored = Number(readOr(join(stateDir(), 'next-id'), '0').trim()) || 0
  const first = Math.max(stored, highestId(root) + 1, floor)
  return Array.from({ length: count }, (_, i) => `O${first + i}`)
}

export function takeIds(root: string, count: number, floor = 1): string[] {
  const dir = stateDir()
  mkdirSync(dir, { recursive: true })
  const lock = join(dir, 'next-id.lock')
  let held = false
  const tries = Math.ceil(Number(process.env.DS_LOCK_MS ?? 5000) / 50)
  for (let n = 0; n < tries && !held; n += 1) {
    try {
      mkdirSync(lock)
      held = true
    } catch {
      sleep(50)
    }
  }
  if (!held) throw new Refusal(`the ID counter is locked; remove ${lock} if no ds command is running`)
  try {
    const ids = nextIds(root, count, floor)
    const last = ids.length ? idNumber(ids[ids.length - 1] ?? 'O0') : Math.max(Number(readOr(join(dir, 'next-id'), '0').trim()) || 0, floor) - 1
    write(join(dir, 'next-id'), String(Math.max(last + 1, floor)))
    return ids
  } finally {
    rmdirSync(lock)
  }
}

export function takeId(root: string): string {
  return takeIds(root, 1)[0] ?? 'O1'
}
