import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { git, gitTry, lines, Refusal, run } from './sh.ts'

export type Commit = { sha: string; subject: string; body: string }
export type Review = {
  time: string
  agent?: string
  branch: string
  base: string
  head: string
  tree: string
  patch: string
  verdict: string
  findings: string
}

export const REVIEWER = 'reviewer'
export const SECURITY_REVIEWER = 'security-reviewer'
const SMALL_EDIT_LINES = 20

export const role = (agent: string): string => agent.replace(/^whetstone:/, '')

export const reviewedBy = (review: Review, agent: string): boolean => role(review.agent ?? REVIEWER) === role(agent)

const FIXUP = /^fixup! /
const SESSION_NAME = /^([^/]+)\/cc-[0-9a-f]{6}-(.+)$/

export function shippedName(branch: string): string {
  const [, type, topic] = SESSION_NAME.exec(branch) ?? []
  return type && topic ? `${type}/${topic}` : branch
}

export const sameBranch = (recorded: string, branch: string): boolean => recorded === branch || shippedName(recorded) === branch

export function landedOn(cwd: string, sha: string, ref: string): boolean {
  return gitTry(cwd, 'merge-base', '--is-ancestor', sha, ref).code === 0
}

// security: diff-tree reads no diff config of the user interface, and these flags pin what is left to config and gitattributes.
const PINNED = [
  '-c',
  'core.quotePath=true',
  '-c',
  'diff.suppressBlankEmpty=false',
  'diff-tree',
  '-r',
  '--no-ext-diff',
  '--no-textconv',
  '--no-relative',
  '--ignore-submodules=none',
  '--diff-algorithm=default',
  '--indent-heuristic',
]

export function patchId(cwd: string, from: string, sha: string): string {
  const diff = ['git', ...PINNED, '--unified=3', '--find-renames', '--text', from, sha]
  const done = run(['bash', '-o', 'pipefail', '-c', '"$@" | git patch-id --verbatim', 'bash', ...diff], cwd)
  const ids = lines(done.out)
  return done.code === 0 && ids.length === 1 ? (ids[0]?.split(' ')[0] ?? '') : ''
}

export function commitsIn(cwd: string, range: string): Commit[] {
  const out = git(cwd, 'log', '--reverse', '-z', '--format=%H%x1f%s%x1f%b', range)
  return out
    .split('\0')
    .filter(Boolean)
    .map((record) => {
      const [sha = '', subject = '', body = ''] = record.replace(/^\n/, '').split('\x1f')
      return { sha, subject, body: body.trim() }
    })
}

export function fixupTarget(subject: string): string | undefined {
  return FIXUP.test(subject) ? subject.replace(FIXUP, '') : undefined
}

export function mergeBase(cwd: string, base: string): string {
  const done = gitTry(cwd, 'merge-base', base, 'HEAD')
  if (done.code !== 0) throw new Refusal(`no merge base between ${base} and HEAD`)
  return done.out.trim()
}

export function changedPaths(cwd: string, sha: string): string[] {
  return lines(git(cwd, 'diff-tree', '--no-commit-id', '--name-only', '-r', '--root', sha))
}

export function clean(cwd: string): boolean {
  return git(cwd, 'status', '--porcelain', '--untracked-files=no') === ''
}

export function tree(cwd: string, rev = 'HEAD'): string {
  return git(cwd, 'rev-parse', `${rev}^{tree}`)
}

export function onRemote(cwd: string, sha: string): boolean {
  return git(cwd, 'branch', '-r', '--contains', sha) !== ''
}

export function conflicted(cwd: string): string[] {
  return lines(gitTry(cwd, 'diff', '--name-only', '--diff-filter=U').out)
}

export function worktreeOf(cwd: string, branch: string): string | undefined {
  let path: string | undefined
  for (const line of git(cwd, 'worktree', 'list', '--porcelain').split('\n')) {
    if (line.startsWith('worktree ')) path = line.slice(9)
    if (line === `branch refs/heads/${branch}`) return path
  }
  return undefined
}

export function defaultBase(cwd: string): string {
  const done = gitTry(cwd, 'symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD')
  return done.code === 0 ? done.out.trim().replace(/^origin\//, '') : 'main'
}

export function globMatch(pattern: string, path: string): boolean {
  if (pattern.endsWith('/')) return path.startsWith(pattern)
  let source = ''
  for (let i = 0; i < pattern.length; i += 1) {
    const char = pattern[i] ?? ''
    if (char === '*' && pattern[i + 1] === '*') {
      source += pattern[i + 2] === '/' ? '(?:.*/)?' : '.*'
      i += pattern[i + 2] === '/' ? 2 : 1
    } else if (char === '*') source += '[^/]*'
    else if (char === '?') source += '[^/]'
    else source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${source}$`).test(path) || path.startsWith(`${pattern}/`)
}

export function literalPrefix(pattern: string): string {
  const at = pattern.search(/[*?]/)
  return at < 0 ? pattern : pattern.slice(0, at)
}

export function overlaps(a: string[], b: string[]): boolean {
  return a.some((x) => b.some((y) => literalPrefix(x).startsWith(literalPrefix(y)) || literalPrefix(y).startsWith(literalPrefix(x))))
}

export function reviewsFile(cwd: string): string {
  return join(git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'reviews.jsonl')
}

export function reviews(cwd: string): Review[] {
  const file = reviewsFile(cwd)
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as Review]
      } catch {
        return []
      }
    })
}

export function remoteOf(cwd: string, branch: string): string {
  return gitTry(cwd, 'config', `branch.${branch}.remote`).out.trim() || 'origin'
}

const OBJECT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
const ABSENT = '000000'
const SUBMODULE = '160000'
const PLAIN_FILE = '100644'

type Change = { old: string; now: string; blobs: string[] }

// security: no result when git cannot read the change, or when it holds a submodule commit or a NUL byte, which a line diff does not show.
function textChanges(cwd: string, from: string, to: string): Change[] | undefined {
  if (!OBJECT.test(from)) return undefined
  const raw = gitTry(cwd, ...PINNED, '--raw', '--no-renames', '--no-abbrev', from, to)
  if (raw.code !== 0) return undefined
  const changes = lines(raw.out).map((line) => {
    const [old = '', now = '', before = '', after = ''] = line.slice(1).split(' ')
    return { old, now, blobs: [before, after].filter((id) => !/^0+$/.test(id)) }
  })
  if (changes.some((c) => c.old === SUBMODULE || c.now === SUBMODULE)) return undefined
  const input = changes.flatMap((c) => c.blobs).join('\n')
  const content = run(['git', 'cat-file', '--batch'], cwd, { input: `${input}\n` })
  return changes.length > 0 && content.code === 0 && !content.out.includes('\0') ? changes : undefined
}

function smallEdit(cwd: string, from: string, to: string): boolean {
  const changes = textChanges(cwd, from, to)
  if (!changes?.every((c) => c.old === c.now || c.now === ABSENT || (c.old === ABSENT && c.now === PLAIN_FILE))) return false
  const counted = gitTry(cwd, ...PINNED, '--numstat', '--no-renames', from, to)
  const sizes = lines(counted.out)
    .map((line) => line.split('\t'))
    .map(([added, removed]) => Number(added) + Number(removed))
  const total = sizes.reduce((sum, n) => sum + n, 0)
  return counted.code === 0 && sizes.length === changes.length && sizes.every((n) => n > 0) && total <= SMALL_EDIT_LINES
}

export function missingReview(cwd: string, branch: string, base: string, tip: string): string | undefined {
  const now = tree(cwd, tip)
  const forkOf = (rev: string): string => {
    const fetched = gitTry(cwd, 'merge-base', `refs/remotes/${remoteOf(cwd, branch)}/${base}`, rev)
    return (fetched.code === 0 ? fetched : gitTry(cwd, 'merge-base', base, rev)).out.trim()
  }
  const from = forkOf(tip)
  const patch = from ? patchId(cwd, from, tip) : ''
  const own = reviews(cwd).filter((r) => sameBranch(r.branch, branch))
  // security: the rig records a patch under the user's config, so a PASS also needs the same patch from the reviewed commit itself.
  const proven = (r: Review): boolean => OBJECT.test(r.head) && patchId(cwd, forkOf(r.head), r.head) === patch && textChanges(cwd, from, tip) !== undefined
  const samePatch = (r: Review): boolean => patch !== '' && r.patch === patch && r.base === base && (r.verdict !== 'PASS' || proven(r))
  const newest = (agent: string): Review | undefined => own.findLast((r) => reviewedBy(r, agent) && (r.tree === now || samePatch(r)))
  const review = newest(REVIEWER)
  if (review && review.verdict !== 'PASS') return REVIEWER
  if (!review) {
    const local = (name = ''): string => name.replace(/^origin\//, '')
    const last = own.findLast((r) => reviewedBy(r, REVIEWER))
    if (last?.verdict !== 'PASS' || local(last.base) !== local(base) || !smallEdit(cwd, last.tree, now)) return REVIEWER
  }
  const security = newest(SECURITY_REVIEWER)
  const secure = security ? security.verdict === 'PASS' : review !== undefined || !own.some((r) => reviewedBy(r, SECURITY_REVIEWER))
  return secure ? undefined : SECURITY_REVIEWER
}
