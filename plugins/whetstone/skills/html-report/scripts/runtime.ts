import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

type Env = Readonly<Record<string, string | undefined>>

export function installArgs(force: boolean): string[] {
  return ['install', '--only-shell', '--no-remove', ...(force ? ['--force'] : []), 'chromium']
}

export function installCommand(cli: string, force: boolean): string {
  return `node "${cli}" ${installArgs(force).join(' ')}`
}

export function installReason(stdout: string, stderr: string): string {
  const lines = stdout.split('\n')
  const header = lines.indexOf('Failed to install browsers')

  return (header < 0 ? stderr.trim().split('\n').pop() : lines[header + 1]) ?? ''
}

function loggedCause(lines: string[]): string | undefined {
  const start = lines.indexOf('Browser logs:')

  if (start < 0) return undefined

  const end = lines.indexOf('Call log:', start)

  return lines
    .slice(start + 1, end < 0 ? undefined : end)
    .map((line) => line.replace(/^\[pid=\d+\](?:\[(?:err|out)\])? /, '').trim())
    .find((line) => line !== '' && !line.startsWith('<'))
}

export function browserFailure(message: string, cli: string): string {
  const lines = message.split('\n')
  const first = (lines[0] ?? '').replace(/^browserType\.launch: /, '')

  if (first.startsWith("Executable doesn't exist")) return `the browser is not installed; run: ${installCommand(cli, false)}`

  if (/sandboxing failed|No usable sandbox/.test(message)) {
    return 'the browser did not start: this host blocks the Chromium sandbox; allow it and run again'
  }

  return `the browser did not start: ${loggedCause(lines) ?? first}; run: ${installCommand(cli, true)}`
}

export function depsHome(env: Env): string {
  const data = env.CLAUDE_PLUGIN_DATA || join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'whetstone')
  return join(data, 'html-report')
}

export function ensureDeps(skillDir: string, depsDir: string, install: (dir: string) => void): boolean {
  const lock = readFileSync(join(skillDir, 'package-lock.json'))
  const digest = createHash('sha256').update(lock).digest('hex')
  const stamp = join(depsDir, '.lock-sha256')
  if (existsSync(join(depsDir, 'node_modules')) && existsSync(stamp) && readFileSync(stamp, 'utf8') === digest) return false
  mkdirSync(depsDir, { recursive: true })
  for (const name of ['package.json', 'package-lock.json']) copyFileSync(join(skillDir, name), join(depsDir, name))
  install(depsDir)
  writeFileSync(stamp, digest)
  return true
}
