import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { depsHome, ensureDeps } from '../../html-report/scripts/runtime.ts'
import { lintConfig, polish, type Run } from './anti-slop.ts'

const SKILL = join(import.meta.dirname, '..')
const RULES_SOURCE = join(SKILL, 'vendor', 'assets', 'anti-slop')

function spawn(command: string, args: readonly string[], cwd: string): Run {
  const done = spawnSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 1 << 30 })
  return { status: done.status, stdout: done.stdout ?? '', stderr: done.stderr || (done.error?.message ?? '') }
}

function install(dir: string): void {
  process.stderr.write(`anti-slop: installing oxlint into ${dir} (first run only)\n`)
  const done = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
  })
  if (done.status !== 0) throw new Error(`npm ci failed: ${done.error?.message ?? done.stderr.trim().split('\n').pop()}`)
}

function read(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

function lint(top: string, args: readonly string[]): Run | { readonly failed: string } {
  const deps = join(dirname(depsHome(process.env)), 'anti-slop')
  try {
    ensureDeps(SKILL, deps, install)
  } catch (error) {
    return { failed: error instanceof Error ? error.message : String(error) }
  }
  const run = mkdtempSync(join(deps, 'run-'))
  try {
    cpSync(RULES_SOURCE, join(run, 'anti-slop'), { recursive: true })
    const config = join(run, '.oxlintrc.json')
    writeFileSync(config, JSON.stringify(lintConfig()))
    return spawn(join(deps, 'node_modules', '.bin', 'oxlint'), ['-c', config, ...args], top)
  } finally {
    rmSync(run, { recursive: true, force: true })
  }
}

const done = polish(process.argv.slice(2), { cwd: process.cwd(), git: (args, cwd) => spawn('git', args, cwd), read, lint })
for (const line of done.out) process.stdout.write(`${line}\n`)
for (const line of done.err) process.stderr.write(`${line}\n`)
process.exitCode = done.code
