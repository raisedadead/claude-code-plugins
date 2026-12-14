import { basename, isAbsolute, join, relative } from 'node:path'

export type Run = { readonly status: number | null; readonly stdout: string; readonly stderr: string }
export type Io = {
  readonly cwd: string
  git(args: readonly string[], cwd: string): Run
  read(path: string): string | undefined
  lint(top: string, args: readonly string[]): Run | { readonly failed: string }
}
export type Outcome = { readonly code: number; readonly out: string[]; readonly err: string[] }

type Changed = Map<string, ReadonlySet<number> | 'all'>
type Finding = { readonly file: string; readonly line: number; readonly code: string; readonly message: string }

export const RULES = [
  'oxc/no-accumulating-spread',
  'anti-slop/no-array-filter-map',
  'anti-slop/no-reduce-accumulator-copy',
  'anti-slop/no-chained-type-assertions',
  'anti-slop/no-conditional-empty-object-spread',
  'anti-slop/no-known-value-widening',
  'anti-slop/no-module-mocking',
  'anti-slop/no-object-parameters',
  'anti-slop/no-reflect-apply',
  'anti-slop/no-reflect-get',
  'anti-slop/no-runtime-typeof',
  'anti-slop/no-shape-in-symbol-names',
  'anti-slop/no-unknown-parameters',
  'anti-slop/no-unknown-returns',
  'anti-slop/no-unknown-type-aliases',
  'anti-slop/no-unsafe-dictionary-type',
  'anti-slop/no-widen-then-assert',
  'anti-slop/require-readable-spacing',
  'anti-slop/require-safety-comment-for-type-assertion',
] as const

const SOURCE = /\.(?:[cm]?[jt]s|[jt]sx)$/
const CONFIGS = ['.oxlintrc.json', '.oxlintrc.jsonc', 'oxlint.config.ts', 'oxlint.config.mts', 'vite.config.ts']
const REGISTERED = /["']anti-slop["']|anti-slop\/index\.ts/
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
const OFFER = 'OFFER: this project runs oxlint without anti-slop; the anti-slop skill can install the rules for good'

export function lintConfig(): {
  readonly categories: { readonly correctness: 'off' }
  readonly jsPlugins: ReadonlyArray<{ readonly name: string; readonly specifier: string }>
  readonly rules: Readonly<Record<string, 'error'>>
} {
  return {
    categories: { correctness: 'off' },
    jsPlugins: [{ name: 'anti-slop', specifier: './anti-slop/index.ts' }],
    rules: Object.fromEntries(RULES.map((rule) => [rule, 'error'])),
  }
}

export function addedLines(diff: string): Map<string, Set<number>> {
  const added = new Map<string, Set<number>>()
  let current: Set<number> | undefined
  let header = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('diff --git ')) {
      current = undefined
      header = true
    } else if (header && line.startsWith('+++ ')) {
      header = false
      const path = line.slice(4).replace(/\t$/, '')
      current = new Set<number>()
      added.set(path, current)
    } else if (current && line.startsWith('@@ ')) {
      const hunk = /^@@ -\S+ \+(\d+)(?:,(\d+))? @@/.exec(line)
      if (!hunk) continue
      const start = Number(hunk[1])
      const count = hunk[2] === undefined ? 1 : Number(hunk[2])
      for (let at = start; at < start + count; at++) current.add(at)
    }
  }
  return added
}

function lastLine(text: string): string | undefined {
  return text
    .split('\n')
    .filter((line) => line.trim())
    .at(-1)
}

function firstLine(text: string): string | undefined {
  return text.split('\n').find((line) => line.trim())
}

function parseJson(text: string | undefined): unknown {
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function ignorePatterns(io: Io, top: string): string[] {
  const config = parseJson(io.read(join(top, '.oxlintrc.json')))
  if (!isRecord(config) || !Array.isArray(config.ignorePatterns)) return []
  return config.ignorePatterns.filter((pattern): pattern is string => typeof pattern === 'string')
}

function runsOxlint(manifest: unknown): boolean {
  if (!isRecord(manifest)) return false
  return DEPENDENCY_FIELDS.some((field) => {
    const deps = manifest[field]
    return isRecord(deps) && 'oxlint' in deps
  })
}

function offers(io: Io, top: string): boolean {
  const listed = io.git(['ls-files', '-z'], top)
  const manifests = listed.stdout.split('\0').filter((path) => basename(path) === 'package.json')
  if (!manifests.some((path) => runsOxlint(parseJson(io.read(join(top, path)))))) return false
  return !CONFIGS.some((name) => REGISTERED.test(io.read(join(top, name)) ?? ''))
}

function findings(stdout: string, top: string): Finding[] | undefined {
  const result = parseJson(stdout)
  if (!isRecord(result) || !Array.isArray(result.diagnostics)) return undefined
  const seen = new Map<string, Finding>()
  for (const item of result.diagnostics) {
    if (!isRecord(item) || !Array.isArray(item.labels)) continue
    const span = isRecord(item.labels[0]) ? item.labels[0].span : undefined
    if (!isRecord(span)) continue
    const filename = String(item.filename)
    const file = isAbsolute(filename) ? relative(top, filename) : filename
    const finding = { file, line: Number(span.line), code: String(item.code), message: String(item.message) }
    seen.set(`${file}:${finding.line}:${String(span.column)}:${finding.code}`, finding)
  }
  return [...seen.values()]
}

function onChanged(changed: Changed, finding: Finding): boolean {
  const lines = changed.get(finding.file)
  return lines === 'all' || (lines?.has(finding.line) ?? false)
}

function byPlace(a: Finding, b: Finding): number {
  if (a.file !== b.file) return a.file < b.file ? -1 : 1
  return a.line - b.line
}

function changedFiles(io: Io, top: string, mergeBase: string): Changed {
  const diff = io.git(
    ['-c', 'core.quotePath=false', 'diff', '--no-prefix', '--no-ext-diff', '--no-color', '--unified=0', '-M', '--diff-filter=ACMRT', mergeBase],
    top,
  )
  const changed: Changed = new Map(addedLines(diff.stdout))
  for (const path of io.git(['ls-files', '-z', '--others', '--exclude-standard'], top).stdout.split('\0')) {
    if (path) changed.set(path, 'all')
  }
  for (const path of changed.keys()) if (!SOURCE.test(path)) changed.delete(path)
  return changed
}

export function polish(argv: readonly string[], io: Io): Outcome {
  const at = argv.indexOf('--base')
  const base = at >= 0 ? argv[at + 1] : undefined
  if (!base) return { code: 64, out: [], err: ['usage: anti-slop --base <ref>'] }
  const shown = io.git(['rev-parse', '--show-toplevel'], io.cwd)
  if (shown.status !== 0) return { code: 64, out: [], err: [`anti-slop: ${io.cwd} is not a git work tree`] }
  const top = shown.stdout.trim()
  if (io.git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`], top).status !== 0) {
    return { code: 64, out: [], err: [`anti-slop: base ${base} does not resolve`] }
  }
  const merged = io.git(['merge-base', base, 'HEAD'], top)
  if (merged.status !== 0) return { code: 64, out: [], err: [`anti-slop: no merge base between ${base} and HEAD`] }
  const changed = changedFiles(io, top, merged.stdout.trim())
  const files = [...changed.keys()].sort()
  const offer = offers(io, top) ? [OFFER] : []
  if (!files.length) return { code: 0, out: ['SLOP: CLEAN 0 file(s), 0 on other lines', ...offer], err: [] }
  const ignores = ignorePatterns(io, top).map((pattern) => `--ignore-pattern=${pattern}`)
  const ran = io.lint(top, ['-f', 'json', '--no-error-on-unmatched-pattern', ...ignores, '--', ...files])
  if ('failed' in ran) return { code: 69, out: [], err: [`anti-slop: ${ran.failed}`] }
  const found = ran.status === 0 || ran.status === 1 ? findings(ran.stdout, top) : undefined
  if (!found) {
    const reason = firstLine(ran.stdout) ?? lastLine(ran.stderr) ?? 'no output'
    return { code: 69, out: [], err: [`anti-slop: oxlint: ${reason}`] }
  }
  const mine = found.filter((finding) => onChanged(changed, finding)).sort(byPlace)
  const other = found.length - mine.length
  const listed = mine.map((finding) => `${finding.file}:${finding.line}: ${finding.code}: ${finding.message}`)
  if (!mine.length) return { code: 0, out: [`SLOP: CLEAN ${files.length} file(s), ${other} on other lines`, ...offer], err: [] }
  return { code: 1, out: [...listed, `SLOP: FOUND ${mine.length} on changed lines, ${other} on other lines, ${files.length} file(s)`, ...offer], err: [] }
}
