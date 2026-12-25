import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { Marked } from 'marked'
import { type Chromium, drawDiagram } from './diagram.ts'
import { workingLabels } from './labels.ts'
import { buildReport } from './layout.ts'
import { browserFailure, depsHome, ensureDeps, installArgs, installCommand, installReason } from './runtime.ts'

type Playwright = { chromium?: Chromium }

const SKILL = resolve(import.meta.dirname, '..')

function print(stream: NodeJS.WriteStream, line: string): void {
  stream.write(`${line.replace(/\p{Bidi_Control}|[^\P{Cc}\n]/gu, '')}\n`)
}

function stop(code: number, message: string): never {
  print(process.stderr, `html-report: ${message}`)
  process.exit(code)
}

function has<K extends string>(value: unknown, key: K): value is Record<K, unknown> {
  return typeof value === 'object' && value !== null && key in value
}

function playwrightCli(dir: string): string {
  return join(dir, 'node_modules', 'playwright-core', 'cli.js')
}

function install(dir: string): void {
  print(process.stderr, `html-report: installing the renderer into ${dir} (first run only)`)

  const packages = spawnSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'ignore', 'pipe'],
  })

  if (packages.status !== 0) stop(69, `npm ci failed: ${packages.error?.message ?? packages.stderr.trim().split('\n').pop()}`)

  const cli = playwrightCli(dir)
  const browser = spawnSync(process.execPath, [cli, ...installArgs(false)], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

  if (browser.status !== 0) {
    const reason = browser.error?.message ?? installReason(browser.stdout, browser.stderr)
    stop(69, `the browser install failed: ${reason}; run: ${installCommand(cli, false)}`)
  }
}

async function load(deps: string, name: string): Promise<unknown> {
  const path = createRequire(join(deps, 'package.json')).resolve(name)
  return import(pathToFileURL(path).href)
}

const [source, target, ...extra] = process.argv.slice(2)
if (!source || !target || extra.length) stop(64, 'usage: html-report <report.md> <report.html>')
let markdown = ''
try {
  markdown = readFileSync(source, 'utf8')
} catch {
  stop(64, `cannot read ${source}`)
}

const deps = depsHome(process.env)
ensureDeps(SKILL, deps, install)

const incomplete = `the renderer in ${deps} is incomplete; delete that directory and run again`
const script = join(deps, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js')

const markedModule = await load(deps, 'marked').catch(() => stop(69, incomplete))

let playwright: Playwright = {}

try {
  playwright = createRequire(join(deps, 'package.json'))('playwright-core')
} catch {
  stop(69, incomplete)
}

if (!has(markedModule, 'Marked') || !playwright.chromium || !existsSync(script)) stop(69, incomplete)

try {
  rmSync(target, { force: true })
} catch {
  stop(73, `cannot replace ${target}`)
}

const browser = await playwright.chromium.launch({ chromiumSandbox: true }).catch((error: Error) => {
  return stop(69, browserFailure(error.message, playwrightCli(deps)))
})
let failure = ''
try {
  const html = await buildReport(markdown, {
    Marked: markedModule.Marked as typeof Marked,
    diagram: (definition, n) => drawDiagram(browser, script, definition, n),
  })
  mkdirSync(dirname(resolve(target)), { recursive: true })
  writeFileSync(target, html)
  const page = await browser.newPage({ viewport: { width: 1500, height: 900 }, colorScheme: 'light', javaScriptEnabled: false, offline: true })
  await page.goto(pathToFileURL(resolve(target)).href, { waitUntil: 'load' })
  const figures = await page.$$('figure.diagram')
  const shots = join(dirname(resolve(target)), `${basename(target, extname(target))}.figures`)
  rmSync(shots, { recursive: true, force: true })
  if (figures.length) mkdirSync(shots)
  for (const [i, figure] of figures.entries()) await figure.screenshot({ path: join(shots, `figure-${i + 1}.png`) })
  print(process.stdout, `wrote ${target} (${Math.round(statSync(target).size / 1024)} KB)`)
  if (figures.length) print(process.stdout, `figures: ${shots} (${figures.length}); read each one`)
  const labels = new Map<string, Set<number>>()
  for (const { line, text } of workingLabels(markdown)) labels.set(text, (labels.get(text) ?? new Set()).add(line))
  for (const [text, lines] of labels) {
    print(
      process.stderr,
      `html-report: "${text}" (${source} lines ${[...lines].join(', ')}) looks like a working label; name the thing by what it does, or define it`,
    )
  }
} catch (error) {
  failure = error instanceof Error ? error.message : String(error)
} finally {
  await browser.close()
}
if (failure) stop(1, failure)
