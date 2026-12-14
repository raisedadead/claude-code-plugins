import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { addedLines, lintConfig, polish, RULES, type Io, type Run } from '../skills/anti-slop/scripts/anti-slop.ts'
import { depsHome } from '../skills/html-report/scripts/runtime.ts'

const CLI = join(import.meta.dirname, '..', 'skills', 'anti-slop', 'scripts', 'anti-slop-cli.ts')
const GIT = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false']

function realGit(args: readonly string[], cwd: string): Run {
  const done = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return { status: done.status, stdout: done.stdout, stderr: done.stderr }
}

function tempRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'anti-slop-'))
  realGit(['init', '-q', '-b', 'main'], root)
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src', 'old.ts'), 'export const a = 1\n')
  realGit(['add', '.'], root)
  realGit([...GIT, 'commit', '-qm', 'base'], root)
  realGit(['switch', '-qc', 'work'], root)
  return root
}

const TOP = '/repo'
const ok = (stdout = ''): Run => ({ status: 0, stdout, stderr: '' })
const fail = (stderr = 'fatal'): Run => ({ status: 128, stdout: '', stderr })

const DIFF = [
  'diff --git src/a.ts src/a.ts',
  '--- src/a.ts',
  '+++ src/a.ts',
  '@@ -3,0 +4,2 @@',
  '+const x = 1',
  '+const y = 2',
  'diff --git README.md README.md',
  '--- README.md',
  '+++ README.md',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  '',
].join('\n')

type Fake = {
  readonly git?: Record<string, Run>
  readonly files?: Record<string, string>
  readonly lint?: Run | { readonly failed: string }
}

function io(fake: Fake = {}): Io & { readonly lintCalls: string[][] } {
  const lintCalls: string[][] = []
  const git: Record<string, Run> = {
    'rev-parse --show-toplevel': ok(`${TOP}\n`),
    'rev-parse --verify --quiet main^{commit}': ok('abc\n'),
    'merge-base main HEAD': ok('abc\n'),
    diff: ok(DIFF),
    'ls-files -z --others --exclude-standard': ok('src/new.ts\0notes.txt\0'),
    'ls-files -z': ok('package.json\0src/a.ts\0'),
    ...fake.git,
  }
  return {
    cwd: `${TOP}/src`,
    lintCalls,
    git(args) {
      const key = args.includes('diff') ? 'diff' : args.join(' ')
      return git[key] ?? fail(`no fake for git ${key}`)
    },
    read: (path) => fake.files?.[path],
    lint(top, args) {
      assert.equal(top, TOP)
      lintCalls.push([...args])
      return fake.lint ?? ok(JSON.stringify({ diagnostics: [] }))
    },
  }
}

function diagnostic(filename: string, line: number, code: string, column = 1): object {
  return { filename, code, message: `${code} message`, labels: [{ span: { line, column } }] }
}

test('a missing --base is a usage error', () => {
  const done = polish([], io())
  assert.equal(done.code, 64)
  assert.match(done.err.join('\n'), /usage: anti-slop --base <ref>/)
})

test('a folder that is not a git work tree exits 64 before any lint', () => {
  const fake = io({ git: { 'rev-parse --show-toplevel': fail('not a git repository') } })
  const done = polish(['--base', 'main'], fake)
  assert.equal(done.code, 64)
  assert.match(done.err.join('\n'), /not a git work tree/)
  assert.equal(fake.lintCalls.length, 0)
})

test('a base that does not resolve exits 64', () => {
  const done = polish(['--base', 'main'], io({ git: { 'rev-parse --verify --quiet main^{commit}': fail() } }))
  assert.equal(done.code, 64)
  assert.match(done.err.join('\n'), /base main does not resolve/)
})

test('a base with no merge base exits 64', () => {
  const done = polish(['--base', 'main'], io({ git: { 'merge-base main HEAD': fail('') } }))
  assert.equal(done.code, 64)
  assert.match(done.err.join('\n'), /no merge base between main and HEAD/)
})

test('a change with no TS or JS file is clean and runs no lint', () => {
  const fake = io({ git: { diff: ok(''), 'ls-files -z --others --exclude-standard': ok('notes.txt\0') } })
  const done = polish(['--base', 'main'], fake)
  assert.equal(done.code, 0)
  assert.deepEqual(done.out, ['SLOP: CLEAN 0 file(s), 0 on other lines'])
  assert.equal(fake.lintCalls.length, 0)
})

test('lists findings on changed lines once, and counts the rest', () => {
  const diagnostics = [
    diagnostic('src/a.ts', 5, 'anti-slop(require-readable-spacing)'),
    diagnostic('src/a.ts', 4, 'anti-slop(no-unknown-returns)'),
    diagnostic('src/a.ts', 4, 'anti-slop(no-unknown-returns)'),
    diagnostic('src/a.ts', 1, 'anti-slop(no-runtime-typeof)'),
    diagnostic('src/new.ts', 9, 'anti-slop(no-reflect-get)'),
  ]
  const fake = io({ lint: { status: 1, stdout: JSON.stringify({ diagnostics }), stderr: '' } })
  const done = polish(['--base', 'main'], fake)
  assert.equal(done.code, 1)
  assert.deepEqual(done.out, [
    'src/a.ts:4: anti-slop(no-unknown-returns): anti-slop(no-unknown-returns) message',
    'src/a.ts:5: anti-slop(require-readable-spacing): anti-slop(require-readable-spacing) message',
    'src/new.ts:9: anti-slop(no-reflect-get): anti-slop(no-reflect-get) message',
    'SLOP: FOUND 3 on changed lines, 1 on other lines, 2 file(s)',
  ])
  assert.deepEqual(fake.lintCalls, [['-f', 'json', '--no-error-on-unmatched-pattern', '--', 'src/a.ts', 'src/new.ts']])
})

test('an absolute filename from oxlint maps to the repo path', () => {
  const stdout = JSON.stringify({ diagnostics: [diagnostic(`${TOP}/src/a.ts`, 5, 'anti-slop(no-reflect-apply)')] })
  const done = polish(['--base', 'main'], io({ lint: { status: 1, stdout, stderr: '' } }))
  assert.equal(done.out[0], 'src/a.ts:5: anti-slop(no-reflect-apply): anti-slop(no-reflect-apply) message')
})

test('only old-line findings are clean, with their count', () => {
  const stdout = JSON.stringify({ diagnostics: [diagnostic('src/a.ts', 1, 'anti-slop(no-runtime-typeof)')] })
  const done = polish(['--base', 'main'], io({ lint: { status: 1, stdout, stderr: '' } }))
  assert.equal(done.code, 0)
  assert.deepEqual(done.out, ['SLOP: CLEAN 2 file(s), 1 on other lines'])
})

test("the project's ignore patterns pass through to oxlint", () => {
  const fake = io({ files: { [`${TOP}/.oxlintrc.json`]: JSON.stringify({ ignorePatterns: ['gen/**', 7] }) } })
  polish(['--base', 'main'], fake)
  assert.deepEqual(fake.lintCalls[0], ['-f', 'json', '--no-error-on-unmatched-pattern', '--ignore-pattern=gen/**', '--', 'src/a.ts', 'src/new.ts'])
})

test('a config that does not parse passes no ignore pattern', () => {
  const fake = io({ files: { [`${TOP}/.oxlintrc.json`]: '{ // a comment\n}' } })
  polish(['--base', 'main'], fake)
  assert.deepEqual(fake.lintCalls[0], ['-f', 'json', '--no-error-on-unmatched-pattern', '--', 'src/a.ts', 'src/new.ts'])
})

test('an install failure exits 69 with its reason', () => {
  const done = polish(['--base', 'main'], io({ lint: { failed: 'npm ci failed: offline' } }))
  assert.equal(done.code, 69)
  assert.deepEqual(done.err, ['anti-slop: npm ci failed: offline'])
})

test('oxlint output that is not a JSON result exits 69 with its first line', () => {
  const lint = { status: 1, stdout: '\nFailed to load JS plugin: ./anti-slop/index.ts\n{', stderr: 'Warning: one\nWarning: two\n' }
  const done = polish(['--base', 'main'], io({ lint }))
  assert.equal(done.code, 69)
  assert.deepEqual(done.err, ['anti-slop: oxlint: Failed to load JS plugin: ./anti-slop/index.ts'])
})

test('an oxlint crash with no stdout exits 69 with its last stderr line', () => {
  const done = polish(['--base', 'main'], io({ lint: { status: 2, stdout: '', stderr: 'first\nlast\n' } }))
  assert.equal(done.code, 69)
  assert.deepEqual(done.err, ['anti-slop: oxlint: last'])
})

test('JSON without diagnostics, or an exit other than 0 or 1, is not a result', () => {
  assert.equal(polish(['--base', 'main'], io({ lint: ok('{"files":[]}') })).code, 69)
  assert.equal(polish(['--base', 'main'], io({ lint: { status: 2, stdout: '{"diagnostics":[]}', stderr: '' } })).code, 69)
  assert.deepEqual(polish(['--base', 'main'], io({ lint: { status: null, stdout: '', stderr: '' } })).err, ['anti-slop: oxlint: no output'])
})

test('offers the install when the project runs oxlint without anti-slop', () => {
  const files = {
    [`${TOP}/package.json`]: JSON.stringify({ devDependencies: { oxlint: '1.98.0' } }),
    [`${TOP}/.oxlintrc.json`]: JSON.stringify({ ignorePatterns: ['plugins/whetstone/skills/anti-slop/vendor/**'] }),
  }
  const done = polish(['--base', 'main'], io({ files }))
  assert.match(done.out.at(-1) ?? '', /^OFFER: /)
})

test('no offer when the config registers the plugin, or the project has no oxlint', () => {
  const withOxlint = { [`${TOP}/package.json`]: JSON.stringify({ dependencies: { oxlint: '1' } }) }
  for (const config of ['{"jsPlugins":[{"name":"anti-slop"}]}', "jsPlugins: ['./tools/oxlint/anti-slop/index.ts']"]) {
    const done = polish(['--base', 'main'], io({ files: { ...withOxlint, [`${TOP}/oxlint.config.ts`]: config } }))
    assert.ok(!done.out.some((line) => line.startsWith('OFFER:')), config)
  }
  const bare = { [`${TOP}/package.json`]: '{"devDependencies":{"vitest":"1"}}' }
  assert.ok(!polish(['--base', 'main'], io({ files: bare })).out.some((line) => line.startsWith('OFFER:')))
  const broken = { [`${TOP}/package.json`]: '{' }
  assert.ok(!polish(['--base', 'main'], io({ files: broken })).out.some((line) => line.startsWith('OFFER:')))
})

test('the offer reads a nested manifest too', () => {
  const fake = io({
    git: { 'ls-files -z': ok('apps/web/package.json\0') },
    files: { [`${TOP}/apps/web/package.json`]: '{"devDependencies":{"oxlint":"1"}}' },
  })
  assert.match(polish(['--base', 'main'], fake).out.at(-1) ?? '', /^OFFER: /)
})

test('added lines: renames, a path with a space, an empty hunk and a one-line hunk', () => {
  const diff = [
    'diff --git old.ts new.ts',
    'similarity index 90%',
    'rename from old.ts',
    'rename to new.ts',
    '--- old.ts',
    '+++ new.ts',
    '@@ not a hunk',
    '@@ -2 +2 @@',
    '-a',
    '+b',
    'diff --git my file.ts my file.ts',
    '--- my file.ts\t',
    '+++ my file.ts\t',
    '@@ -5,2 +4,0 @@',
    '-gone',
    '-gone',
    '@@ -9,0 +10,3 @@',
    '+1',
    '+++ looks like a header',
    '+3',
    '@@ -20,0 +21 @@',
    '+4',
  ].join('\n')
  const lines = addedLines(diff)
  assert.deepEqual([...(lines.get('new.ts') ?? [])], [2])
  assert.deepEqual([...(lines.get('my file.ts') ?? [])], [10, 11, 12, 21])
  assert.equal(lines.has('old.ts'), false)
  assert.equal(lines.size, 2)
})

test('the config runs only the anti-slop rules', () => {
  const config = lintConfig()
  assert.deepEqual(config.categories, { correctness: 'off' })
  assert.deepEqual(config.jsPlugins, [{ name: 'anti-slop', specifier: './anti-slop/index.ts' }])
  assert.equal(RULES.length, 19)
  assert.ok(RULES.every((rule) => config.rules[rule] === 'error'))
})

test('each anti-slop rule in the config is a vendored rule file', () => {
  const vendored = readdirSync(join(import.meta.dirname, '..', 'skills', 'anti-slop', 'vendor', 'assets', 'anti-slop', 'rules'))
    .map((name) => `anti-slop/${name.replace(/\.ts$/, '')}`)
    .sort()
  assert.deepEqual(RULES.filter((rule) => rule.startsWith('anti-slop/')).sort(), vendored)
})

test('real git: non-ASCII paths, prefix settings, uncommitted and untracked lines', () => {
  const root = tempRepo()
  try {
    realGit(['config', 'diff.mnemonicPrefix', 'true'], root)
    writeFileSync(join(root, 'src', 'café.ts'), 'export const b = 2\n')
    realGit(['add', '.'], root)
    realGit([...GIT, 'commit', '-qm', 'café'], root)
    writeFileSync(join(root, 'src', 'old.ts'), 'export const a = 1\nexport const c = 3\n')
    writeFileSync(join(root, 'src', 'ünt.ts'), 'export const d = 4\n')
    const calls: string[][] = []
    const stdout = JSON.stringify({
      diagnostics: [diagnostic('src/café.ts', 1, 'anti-slop(x)'), diagnostic('src/old.ts', 2, 'anti-slop(y)'), diagnostic('src/old.ts', 1, 'anti-slop(z)')],
    })
    const fake: Io = {
      cwd: join(root, 'src'),
      git: realGit,
      read: () => undefined,
      lint(_top, args) {
        calls.push([...args])
        return { status: 1, stdout, stderr: '' }
      },
    }
    const done = polish(['--base', 'main'], fake)
    assert.deepEqual(calls[0]?.slice(-3), ['src/café.ts', 'src/old.ts', 'src/ünt.ts'])
    assert.deepEqual(done.out, [
      'src/café.ts:1: anti-slop(x): anti-slop(x) message',
      'src/old.ts:2: anti-slop(y): anti-slop(y) message',
      'SLOP: FOUND 2 on changed lines, 1 on other lines, 3 file(s)',
    ])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

const installed = existsSync(join(dirname(depsHome(process.env)), 'anti-slop', 'node_modules', '.bin', 'oxlint'))

test.skipIf(!installed)('the pinned oxlint flags a changed line with the vendored rules', () => {
  const root = tempRepo()
  try {
    writeFileSync(join(root, 'src', 'new.ts'), 'export function f(): unknown {\n  return 1\n}\n')
    const result = spawnSync(process.execPath, [CLI, '--base', 'main'], { cwd: root, encoding: 'utf8' })
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stdout, /^src\/new\.ts:1: anti-slop\(no-unknown-returns\): /m)
    assert.match(result.stdout, /^SLOP: FOUND \d+ on changed lines, 0 on other lines, 1 file\(s\)$/m)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
