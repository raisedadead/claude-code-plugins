import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'
import { Marked } from 'marked'
import { test } from 'vitest'
import { workingLabels } from '../skills/html-report/scripts/labels.ts'
import { buildReport, type Diagram } from '../skills/html-report/scripts/layout.ts'
import { browserFailure, depsHome, ensureDeps, installReason } from '../skills/html-report/scripts/runtime.ts'

const SKILL = join(import.meta.dirname, '..', 'skills', 'html-report')
const FIXTURE = readFileSync(join(import.meta.dirname, 'fixtures', 'report.md'), 'utf8')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><text>ok</text></svg>'
const BIN = join(import.meta.dirname, '..', 'bin', 'html-report')
const drawn: Diagram = async () => ({ svg: SVG, title: '', desc: '' })

function build(markdown: string, diagram: Diagram = drawn): Promise<string> {
  return buildReport(markdown, { Marked, diagram })
}

function at(html: string, needle: string): number {
  const index = html.indexOf(needle)
  assert.ok(index >= 0, `missing ${needle}`)
  return index
}

test('puts the answer and the decisions above the body and the sources last', async () => {
  const html = await build(FIXTURE)
  const main = html.slice(at(html, '<main'))
  assert.ok(at(main, 'class="box answer"') < at(main, 'class="box decisions"'))
  assert.ok(at(main, 'class="box decisions"') < at(main, '<h2 id="1-context"'))
  assert.ok(at(main, '<h2 id="4-risks"') < at(main, 'class="sources"'))
  assert.doesNotMatch(html, /<h2[^>]*>Summary</)
})

test('lists the body headings in the contents with the three fixed links', async () => {
  const html = await build(FIXTURE)
  const nav = html.slice(at(html, '<nav'), at(html, '</nav>'))
  for (const id of ['answer', 'decisions', '1-context', '11-current-cache', '3-measurements', 'sources']) at(nav, `href="#${id}"`)
  assert.doesNotMatch(nav, /href="#summary"/)
})

test('collapses a table over 12 rows and leaves a short table open', async () => {
  const html = await build(FIXTURE)
  assert.equal(html.match(/<details class="long">/g)?.length, 1)
  at(html, 'Show table (13 rows)')
})

test('keeps a heading that only resembles a fixed section in the body', async () => {
  const html = await build('# T\n\n## Decision log\n\nx\n\n## Questions for reviewers\n\ny\n')
  assert.doesNotMatch(html, /class="box/)
  at(html, '<h2 id="decision-log"')
})

test('embeds each diagram as an image with its title and description as the alt text', async () => {
  const html = await build(FIXTURE, async () => ({ svg: SVG, title: 'Read & write', desc: 'Every write goes to Redis' }))
  const image = /<figure class="diagram"><img alt="([^"]*)" src="data:image\/svg\+xml;base64,([^"]+)"><\/figure>/.exec(html)
  assert.ok(image)
  assert.equal(image[1], 'Read &amp; write. Every write goes to Redis')
  assert.equal(Buffer.from(image[2] ?? '', 'base64').toString('utf8'), SVG)
  assert.doesNotMatch(html, /flowchart LR/)
})

test('fails the build on a diagram that does not render, and names it', async () => {
  const markdown = '# T\n\n```mermaid\ngraph TD\n  A-->B\n```\n\n```mermaid\ngraph TD; A-->\n```\n'
  const broken: Diagram = async (source) => {
    if (source.includes('A-->\n') || source.endsWith('A-->')) throw new Error('Parse error on line 1')
    return { svg: SVG, title: '', desc: '' }
  }
  await assert.rejects(build(markdown, broken), (error: Error) => {
    assert.equal(error.message, 'diagram 2 ("graph TD; A-->"): Parse error on line 1')
    return true
  })
})

test('finds the working labels in the prose', () => {
  const markdown = '# T\n\nMerge the T13 PRs.\n\n- Run it in fCC:1:2 or fCC:1.2, then close §T13.\n'
  assert.deepEqual(workingLabels(markdown), [
    { line: 3, text: 'T13' },
    { line: 5, text: 'fCC:1:2' },
    { line: 5, text: 'fCC:1.2' },
    { line: 5, text: '§T13' },
  ])
})

test('ignores a label in code, in a link, in a comment, in an open item and inside a longer word', () => {
  const markdown =
    '# T\n\nRun `T13-run.sh` at `src/a.ts:12:3`.\n\n```sh\nT13 fCC:1:2\n```\n\nIPv4, E2E, S3, Q3 and [the run](https://x.dev/T13). <!-- T13 -->\n\n§ The next point.\n\n- B4 [H] Approve the PR\n'
  assert.deepEqual(workingLabels(markdown), [])
})

test('escapes the page title', async () => {
  const html = await build('# A <b>bold</b> & co\n\ntext\n')
  at(html, '<title>A bold &amp; co</title>')
})

function launchError(...logs: string[]): string {
  return [
    'browserType.launch: Target page, context or browser has been closed',
    'Browser logs:',
    ...logs,
    'Call log:',
    '  - <launching> /cache/shell --headless',
    '',
  ].join('\n')
}

const FORCE = 'run: node "/data/cli.js" install --only-shell --no-remove --force chromium'

test('names the install command for a missing browser', () => {
  const missing = browserFailure("browserType.launch: Executable doesn't exist at /cache/shell\nbox", '/data/cli.js')
  assert.equal(missing, 'the browser is not installed; run: node "/data/cli.js" install --only-shell --no-remove chromium')
})

test('takes the cause of a failed start from the browser logs and forces a reinstall', () => {
  const message = launchError(
    '',
    '<launching> /cache/shell --headless',
    '<launched> pid=7',
    '[pid=7] <gracefully close start>',
    '[pid=7][err] error while loading shared libraries: libnss3.so',
  )

  assert.equal(browserFailure(message, '/data/cli.js'), `the browser did not start: error while loading shared libraries: libnss3.so; ${FORCE}`)
})

test('keeps the first line of a failed start when the browser logs give no cause', () => {
  const message = launchError('', '<launching> /cache/shell --headless', '<launched> pid=7')
  assert.equal(browserFailure(message, '/data/cli.js'), `the browser did not start: Target page, context or browser has been closed; ${FORCE}`)
})

test('blames the host for a blocked sandbox and offers no install command', () => {
  const rewritten = launchError('Chromium sandboxing failed!', '================================')
  const raw = launchError('[pid=7][err] FATAL: No usable sandbox! Update your kernel')
  const expected = 'the browser did not start: this host blocks the Chromium sandbox; allow it and run again'
  assert.equal(browserFailure(rewritten, '/data/cli.js'), expected)
  assert.equal(browserFailure(raw, '/data/cli.js'), expected)
})

test('takes the reason for a failed browser install from stdout, else from stderr', () => {
  assert.equal(installReason('10%\nFailed to install browsers\nError: ECONNRESET\n    at x\n', 'noise'), 'Error: ECONNRESET')
  assert.equal(installReason('10%\n', 'first\nlast\n'), 'last')
})

test('installs the renderer once and again only when the lockfile changes', () => {
  const root = mkdtempSync(join(tmpdir(), 'html-report-'))
  try {
    const skill = join(root, 'skill')
    const deps = join(root, 'deps')
    for (const [name, body] of [
      ['package.json', '{}'],
      ['package-lock.json', '{"v":1}'],
    ] as const) {
      spawnSync('mkdir', ['-p', skill])
      writeFileSync(join(skill, name), body)
    }
    const runs: string[] = []
    const install = (dir: string): void => {
      runs.push(dir)
      spawnSync('mkdir', ['-p', join(dir, 'node_modules')])
    }
    assert.equal(ensureDeps(skill, deps, install), true)
    assert.equal(ensureDeps(skill, deps, install), false)
    writeFileSync(join(skill, 'package-lock.json'), '{"v":2}')
    assert.equal(ensureDeps(skill, deps, install), true)
    assert.deepEqual(runs, [deps, deps])
    assert.equal(readFileSync(join(deps, 'package-lock.json'), 'utf8'), '{"v":2}')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

function scratch(run: (root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), 'html-report-'))
  try {
    run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function put(path: string, body: string, mode = 0o644): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, body, { mode })
}

function lockDigest(): string {
  return createHash('sha256')
    .update(readFileSync(join(SKILL, 'package-lock.json')))
    .digest('hex')
}

function render(source: string, out: string, env: Record<string, string> = {}) {
  return spawnSync(BIN, [source, out], { encoding: 'utf8', env: { ...process.env, ...env } })
}

test('stops with one line and writes nothing when the browser is missing', () => {
  scratch((root) => {
    const deps = join(root, 'html-report')
    put(join(deps, 'node_modules', 'marked', 'index.js'), 'exports.Marked = class {}\n')
    put(join(deps, 'node_modules', 'mermaid', 'dist', 'mermaid.min.js'), '')
    put(
      join(deps, 'node_modules', 'playwright-core', 'index.js'),
      'exports.chromium = { launch: async () => { throw new Error("browserType.launch: Executable doesn\'t exist at /nope\\nbox") } }\n',
    )
    put(join(deps, '.lock-sha256'), lockDigest())
    const out = join(root, 'out.html')
    const result = render(join(import.meta.dirname, 'fixtures', 'report.md'), out, { CLAUDE_PLUGIN_DATA: root })
    assert.equal(result.status, 69, result.stderr)
    assert.equal(result.stderr.trim().split('\n').length, 1, result.stderr)
    assert.match(result.stderr, /the browser is not installed; run: node ".*cli\.js" install --only-shell --no-remove chromium$/m)
    assert.equal(existsSync(out), false)
  })
})

test('stops with the reason and keeps no stamp when the browser install fails', () => {
  scratch((root) => {
    const bin = join(root, 'bin')
    put(
      join(bin, 'npm'),
      [
        '#!/bin/sh',
        'mkdir -p node_modules/playwright-core',
        "cat > node_modules/playwright-core/cli.js <<'END'",
        "console.log('Failed to install browsers\\nError: ECONNRESET\\n    at x')",
        'process.exit(1)',
        'END',
        '',
      ].join('\n'),
      0o755,
    )
    const out = join(root, 'out.html')

    const result = render(join(import.meta.dirname, 'fixtures', 'report.md'), out, {
      CLAUDE_PLUGIN_DATA: root,
      PATH: `${bin}:${process.env.PATH}`,
    })

    assert.equal(result.status, 69, result.stderr)
    assert.match(result.stderr, /the browser install failed: Error: ECONNRESET; run: node ".*cli\.js" install /)
    assert.equal(existsSync(join(root, 'html-report', '.lock-sha256')), false)
    assert.equal(existsSync(out), false)
  })
})

test('pins the same marked version for the tests and the renderer', () => {
  const pin = (path: string): unknown =>
    JSON.parse(readFileSync(path, 'utf8')).dependencies?.marked ?? JSON.parse(readFileSync(path, 'utf8')).devDependencies?.marked
  assert.equal(pin(join(SKILL, 'package.json')), pin(join(import.meta.dirname, '..', '..', '..', 'package.json')))
})

test('keeps the renderer in the plugin data directory, or in the user cache without one', () => {
  assert.equal(depsHome({ CLAUDE_PLUGIN_DATA: '/data/whetstone' }), '/data/whetstone/html-report')
  assert.equal(depsHome({ XDG_CACHE_HOME: '/cache', HOME: '/home/u' }), '/cache/whetstone/html-report')
  assert.match(depsHome({}), /\/\.cache\/whetstone\/html-report$/)
})

function installed(): boolean {
  const deps = depsHome(process.env)
  const stamp = join(deps, '.lock-sha256')

  if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== lockDigest()) return false

  const { registry } = createRequire(join(deps, 'package.json'))('playwright-core/lib/coreBundle')

  return existsSync(registry.registry.findExecutable('chromium-headless-shell').executablePath('javascript') ?? '')
}

const ready = installed()

test('allows only the script of the page in a policy that precedes all other content', async () => {
  const html = await build('# T\n\n<script>window.raw = 1</script>\n')
  const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)
  assert.ok(policy)
  const own = html.slice(html.lastIndexOf('<script>') + '<script>'.length, html.lastIndexOf('</script>'))
  const digest = createHash('sha256').update(own).digest('base64')
  assert.equal(policy[1], `script-src 'sha256-${digest}'; object-src 'none'; frame-src 'none'; base-uri 'none'`)
  assert.match(html, /^<!doctype html><html lang="en"><head><meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" /)
})

test.skipIf(!ready)('runs the script of the page and no script from the markdown when a reader opens it', async () => {
  const html = await build('# T\n\n<script>window.raw = 1</script>\n\n<img src="data:image/png;base64,AAAA" onerror="window.handler = 1">\n')
  const { chromium } = createRequire(join(depsHome(process.env), 'package.json'))('playwright-core')
  const browser = await chromium.launch({ chromiumSandbox: true })

  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 }, offline: true })
    await page.setContent(html, { waitUntil: 'load' })
    const ran = await page.evaluate("[window.raw ?? 0, window.handler ?? 0, document.querySelector('nav.toc details').open]")
    assert.deepEqual(ran, [0, 0, false])
  } finally {
    await browser.close()
  }
})

test('writes no control or text-direction character but the newline to the terminal when it stops', () => {
  scratch((root) => {
    const source = join(root, 'a\u001b[31m\u009b2J\r\t\u0007\u007f\u0080\u009f\u202e\u2066\u200f\u00a0é\nb.md')
    const result = render(source, join(root, 'out.html'))
    assert.equal(result.status, 64, result.stderr)
    assert.equal(result.stderr, `html-report: cannot read ${join(root, 'a[31m2J\u00a0é\nb.md')}\n`)
  })
})

test.skipIf(!ready)('stops with one clean line when the target is a directory', () => {
  scratch((root) => {
    const source = join(root, 'in.md')
    const target = join(root, 'out\u001b[2J.html')
    writeFileSync(source, '# T\n')
    mkdirSync(target)
    const result = render(source, target)
    assert.equal(result.status, 73, result.stderr)
    assert.equal(result.stderr, `html-report: cannot replace ${join(root, 'out[2J.html')}\n`)
  })
})

test.skipIf(!ready)('writes no control or text-direction character of a path to the terminal when it succeeds', () => {
  scratch((root) => {
    const source = join(root, 'in\u001b[31m\u202e.md')
    const target = join(root, 'out\u001b[2J\u202e.html')
    writeFileSync(source, '# T\n\nThe O12 row waits.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n')
    const result = render(source, target)
    assert.equal(result.status, 0, result.stderr)
    assert.ok(existsSync(target))
    assert.ok(result.stdout.startsWith(`wrote ${join(root, 'out[2J.html')} (`), JSON.stringify(result.stdout))
    assert.ok(result.stdout.includes(`figures: ${join(root, 'out[2J.figures')} (1)`), JSON.stringify(result.stdout))
    assert.ok(result.stderr.includes(`(${join(root, 'in[31m.md')} lines 3)`), JSON.stringify(result.stderr))
  })
})

test.skipIf(!ready)('draws an HTML label as valid XML and takes the alt text from the diagram', () => {
  scratch((root) => {
    const source = join(root, 'label.md')
    const out = join(root, 'label.html')
    writeFileSync(source, '# T\n\n```mermaid\nflowchart LR\n  accTitle: Write path\n  accDescr: The app writes to Redis\n  A["first<br/>second"] --> B\n```\n')
    const result = render(source, out)
    assert.equal(result.status, 0, result.stderr)
    const image = /<img alt="([^"]*)" src="data:image\/svg\+xml;base64,([^"]+)">/.exec(readFileSync(out, 'utf8'))
    assert.ok(image)
    assert.equal(image[1], 'Write path. The app writes to Redis')
    const svg = Buffer.from(image[2] ?? '', 'base64').toString('utf8')
    assert.match(svg, /<br[^>]*\/>/)
    assert.doesNotMatch(svg, /<br(?![^>]*\/>)/)
    assert.match(svg, /font-family:Helvetica/)
    assert.equal(existsSync(join(root, 'label.figures', 'figure-1.png')), true)
  })
})

test.skipIf(!ready)('exits 1 on a broken diagram, shows no browser frames and removes the earlier page', () => {
  scratch((root) => {
    const source = join(root, 'bad.md')
    const out = join(root, 'bad.html')
    writeFileSync(source, '# T\n\n```mermaid\ngraph TD; A-->\n```\n')
    writeFileSync(out, 'stale')
    const result = render(source, out)
    assert.equal(result.status, 1, result.stderr)
    assert.match(result.stderr, /^html-report: diagram 1 \("graph TD; A-->"\): Parse error/)
    assert.doesNotMatch(result.stderr, /^ {4}at |page\.evaluate/m)
    assert.equal(existsSync(out), false)
  })
})

test.skipIf(!ready)('sends no request and runs no script for what the markdown embeds, and still draws the figures', async () => {
  const requests: string[] = []
  const remover = `<script>addEventListener('DOMContentLoaded', () => document.querySelectorAll('figure').forEach((f) => f.remove()))</script>`

  const server = createServer((request, response) => {
    requests.push(request.url ?? '')
    response.end()
  })

  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening))

  const address = server.address()

  assert.ok(address instanceof Object)

  const url = `http://127.0.0.1:${address.port}`
  const root = mkdtempSync(join(tmpdir(), 'html-report-'))

  try {
    const source = join(root, 'remote.md')

    writeFileSync(
      source,
      `# T\n\n${remover}\n\n<script src="${url}/script.js"></script>\n\n<img src="${url}/image.png">\n\n<iframe src="${url}/frame.html"></iframe>\n\n\`\`\`mermaid\nflowchart LR\n  A["<img src='${url}/label.png'>"] --> B\n\`\`\`\n`,
    )

    await promisify(execFile)(BIN, [source, join(root, 'remote.html')])

    assert.deepEqual(requests, [])
    assert.equal(existsSync(join(root, 'remote.figures', 'figure-1.png')), true)
  } finally {
    server.close()
    rmSync(root, { recursive: true, force: true })
  }
})
