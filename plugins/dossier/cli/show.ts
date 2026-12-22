import { join } from 'node:path'
import { type Review, reviews, role, REVIEWER, sameBranch } from '../engine/branch.ts'
import { checks, commits, confirmed, decisions, edges, header, noteOf, rows, section } from '../engine/plan.ts'
import { gitTry, Refusal } from '../engine/sh.ts'
import { type Kept, keptDossiers, ledgerRoot, liveDossiers, pickLive, read, readOr, sessionsOf, worklog } from '../engine/store.ts'
import { type Args, flag } from './plan.ts'

type Result = { ok: boolean; exit: number; at?: string }

const RUNS = { last: ['check.txt', 'check'], baseline: ['baseline.txt', 'check --baseline'] } as const
const LOGGED = /^- (?:(\d{4}-\d{2}-\d{2} \d{2}:\d{2}) )?(.*)$/

function entries(dossier: Kept): { at?: string; text: string }[] {
  return worklog(dossier).map((line) => {
    const [, at, text = ''] = LOGGED.exec(line) ?? []
    return { ...(at ? { at } : {}), text }
  })
}

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function resultsOf(dossier: Kept, [name, verb]: readonly [string, string]): (check: string) => Result | undefined {
  const output = readOr(join(dossier.dir, name))
  const at = entries(dossier).findLast((e) => e.text.startsWith(`${verb} OK `) || e.text.startsWith(`${verb} FAIL `))?.at
  return (check) => {
    const [, status, exit] = new RegExp(`^(OK|FAIL) ${literal(check)}(?: \\((?:guard|built)\\))?: exit (-?\\d+),`, 'm').exec(output) ?? []
    return status ? { ok: status === 'OK', exit: Number(exit), ...(at ? { at } : {}) } : undefined
  }
}

function reviewsOf(cwd: string, branch: string | undefined): object[] {
  if (!branch || gitTry(cwd, 'rev-parse', '--git-dir').code !== 0) return []
  return reviews(cwd)
    .filter((r: Review | null) => r?.branch !== undefined && sameBranch(r.branch, branch))
    .map(({ time, agent, verdict, base, head, findings }) => ({ time, agent: role(agent ?? REVIEWER), verdict, base, head, findings }))
}

function named(cwd: string, wanted: string | undefined): Kept {
  const root = ledgerRoot(cwd)
  const all = keptDossiers(root)
  if (wanted === undefined) {
    const live = pickLive(cwd, liveDossiers(root), undefined, sameBranch)
    return { ...live, archived: false }
  }
  const found = all.find((d) => d.name === wanted) ?? all.find((d) => d.slug === wanted)
  if (!found) throw new Refusal(`no dossier named ${wanted}`)
  return found
}

export function cmdShow(cwd: string, args: Args): string {
  const dossier = named(cwd, args._[0] ?? flag(args, 'dossier') ?? process.env.DS_DOSSIER)
  const text = read(dossier.file)
  const head = header(text)
  const title = /^# (.+)$/m.exec(text)?.[1]?.trim()
  const said = confirmed(text)
  const found = checks(text)
  const last = resultsOf(dossier, RUNS.last)
  const baseline = resultsOf(dossier, RUNS.baseline)
  const listed = rows(text)
  return JSON.stringify({
    slug: dossier.slug,
    name: dossier.name,
    path: dossier.dir,
    archived: dossier.archived,
    ...(title ? { title } : {}),
    header: head,
    goal: section(text, 'Goal'),
    scope: section(text, 'Scope'),
    decisions: decisions(text),
    ...(said ? { confirmed: said } : {}),
    checks: found.checks.map((c) => ({ ...c, last: last(c.name), baseline: baseline(c.name) })),
    badChecks: found.errors,
    edges: edges(text),
    commits: commits(text),
    rows: listed.rows.map(({ id, state, who, title: name, tail }) => {
      const note = noteOf(text, id)
      return { id, state, who, title: name, tail, ...(note ? { note } : {}) }
    }),
    badRows: listed.bad,
    reviews: reviewsOf(cwd, head.branch),
    worklog: entries(dossier),
    sessions: sessionsOf(dossier),
  })
}
