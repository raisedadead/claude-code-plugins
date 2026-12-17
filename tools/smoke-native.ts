// Opt-in, POSIX, Node 22.18+. Only the provider is synthetic; both packages run inside the installed host.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type ServerResponse } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import { createInterface } from 'node:readline'

const [host, binary, ...extra] = process.argv.slice(2)
if ((host !== 'omp' && host !== 'pi') || (binary !== undefined && !isAbsolute(binary)) || extra.length) {
  console.error('usage: node tools/smoke-native.ts <omp|pi> [absolute-host-executable]')
  process.exit(64)
}
const executable = binary ?? execFileSync('which', [host], { encoding: 'utf8', timeout: 2000 }).trim()
assert(isAbsolute(executable), `Supply an absolute path to ${host}`)
accessSync(executable, constants.X_OK)
const omp = host === 'omp'
const root = realpathSync(mkdtempSync(join(tmpdir(), 'native-smoke-')))
const cwd = join(root, 'work tree')
const home = join(root, 'home')
const agent = join(home, omp ? '.omp/agent' : '.pi/agent')
const env = {
  HOME: home,
  TMPDIR: join(root, 'tmp'),
  PI_CODING_AGENT_DIR: agent,
  PATH: `${dirname(process.execPath)}:${dirname(executable)}:/usr/bin:/bin:/usr/sbin:/sbin`,
  LANG: 'en_US.UTF-8',
  NO_COLOR: '1',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_TERMINAL_PROMPT: '0',
  PI_OFFLINE: '1',
  PI_SKIP_VERSION_CHECK: '1',
  PI_TELEMETRY: '0',
}
const dossier = join(root, 'installed dossier')
const whetstone = join(root, 'installed whetstone')
const marker = `parent-only-${randomUUID()}`
const args = `${marker} "two  words" --label=β $literal`
const fixtures = ['A', 'B'].map((claim) => ({ claim, file: `facts-${claim}.txt`, quote: `${claim}: ${randomUUID()}`, stage: 'grounder' }))
const input = { batch: 1, claims: fixtures.map(({ claim, file }) => ({ claim, source: `${file}:1` })) }
const stop = new AbortController()
const stopped = once(stop.signal, 'abort')
const fail = stop.abort.bind(stop)
let stage = 'command'
let requests = 0

type Message = { role: string; content: string | { text?: string }[] | null; tool_call_id?: string }
type Request = { model: string; messages: Message[]; tools: { function: { name: string } }[] }
function text({ content }: Message): string {
  return Array.isArray(content) ? content.map((part) => part.text).join('\n') : (content ?? '')
}

function replay({ model, messages, tools }: Request) {
  assert.equal(model, 'capture')
  const names = tools.map((tool) => tool.function.name)
  const user = messages
    .filter((m) => m.role === 'user')
    .map(text)
    .join('\n')
  function call(id: string, name: string, input: object) {
    assert(names.includes(name), `Missing ${name} tool: ${names.join(', ')}`)
    return { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(input) } }] }
  }
  function result(id: string) {
    const receipt = messages.find((m) => m.role === 'tool' && m.tool_call_id === id)
    assert(receipt, `Missing result for ${id}`)
    return text(receipt)
  }

  if (stage === 'command') {
    const skill = join(dossier, 'skills/dossier-build')
    const directory = /The user invoked \/dossier:build\. Skill directory: ([^\n]+)/.exec(user)?.[1]
    assert(directory, 'No expanded /dossier:build command')
    assert.equal(realpathSync(directory), skill)
    const section = /^# [^\n]+\n\n[^\n]+/m.exec(readFileSync(join(skill, 'SKILL.md'), 'utf8'))
    assert(section && user.includes(section[0]), 'Missing installed build instructions')
    assert(user.includes(`User arguments:\n${args}`), 'Command arguments were changed')
    stage = 'grounders'
    if (!omp) return call('call_verify', 'whetstone_verify_claims', input)
    // The host's eval kernel must import the generated package at its temporary path.
    const entry = join(whetstone, 'runtime/native/omp-run.ts')
    const code = `const { verifyClaims } = await import(${JSON.stringify(entry)}); print(await verifyClaims(agent, ${JSON.stringify(input)}))`
    return call('call_verify', 'eval', { language: 'js', code, title: 'Verifying fixture claim', timeout: 25 })
  }
  if (user.includes(marker)) {
    const report = result('call_verify')
    for (const fixture of fixtures) {
      assert.equal(fixture.stage, 'ruled', `Missing grounder for ${fixture.file}: ${report}`)
      assert(report.includes(`${fixture.file}:1`) && report.includes(fixture.quote), `Missing evidence in parent result: ${report}`)
    }
    assert.match(report, /tally/)
    assert.match(report, /CONFIRMED/)
    assert.doesNotMatch(report, /UNRULED/)
    stage = 'complete'
    return { content: 'Replay complete.' }
  }

  // Batches can interleave. Identify each child by its mission, never by request order.
  const system = messages
    .filter((m) => m.role === 'system' || m.role === 'developer')
    .map(text)
    .join('\n')
  assert.match(system, /whetstone-grounder — independent verification/)
  const fixture = fixtures.find((f) => user.includes(`1. CLAIM: ${f.claim}`) && user.includes(`SOURCE: ${f.file}:1`))
  assert(fixture, 'Missing grounder assignment')
  const { file, claim, quote } = fixture
  const transcript = JSON.stringify(messages)
  assert(!transcript.includes(marker), 'Grounder inherited parent prompt')
  for (const other of fixtures) {
    if (other !== fixture) assert(!transcript.includes(`${other.file}:1`) && !transcript.includes(other.quote), 'Grounder inherited sibling evidence')
  }
  if (fixture.stage === 'grounder') {
    assert(!messages.some((m) => m.role === 'assistant' || m.role === 'tool'), 'Grounder inherited prior turns')
    // The omp agent file grants write; only the packaged extension enforces the evidence restriction.
    if (omp) {
      fixture.stage = 'denial'
      return call(`call_write_${claim}`, 'write', { path: `outside-${claim}.md`, content: 'unassigned' })
    }
    assert.deepEqual(names, ['read'])
  } else if (fixture.stage === 'denial') {
    assert.match(result(`call_write_${claim}`), /only the assigned evidence file may be written/i)
    assert(!existsSync(join(cwd, `outside-${claim}.md`)), 'Unassigned file written')
  } else {
    assert.equal(fixture.stage, 'read')
    assert(result(`call_read_${claim}`).includes(quote), `Read did not return ${file}`)
    fixture.stage = 'ruled'
    return { content: JSON.stringify({ verdicts: [{ id: 1, verdict: 'CONFIRMED', quote, why: `The first line records ${claim}.` }] }) }
  }
  fixture.stage = 'read'
  return call(`call_read_${claim}`, 'read', { path: file })
}

function stream(res: ServerResponse, delta: object) {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  function frame(data: object, finish_reason: string | null = null) {
    const choices = [{ index: 0, delta: data, finish_reason }]
    res.write(`data: ${JSON.stringify({ id: `chatcmpl-${requests}`, object: 'chat.completion.chunk', created: 1, model: 'capture', choices })}\n\n`)
  }
  frame({ role: 'assistant' })
  frame(delta)
  frame({}, 'tool_calls' in delta ? 'tool_calls' : 'stop')
  res.end('data: [DONE]\n\n')
}

const server = createServer(async (req, res) => {
  try {
    assert(++requests <= 40, 'Too many provider requests')
    let body = ''
    for await (const part of req.setEncoding('utf8')) {
      body += part
      assert(body.length < 2_000_000, 'Oversized provider request')
    }
    const payload = body.startsWith('{') ? JSON.parse(body) : {}
    // omp probes capabilities, including a streaming POST, before the first turn.
    if (omp && !payload.tools?.length) {
      if (payload.stream) stream(res, { content: 'OK' })
      else res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[]}')
      return
    }
    assert.equal(req.method, 'POST')
    assert.equal(req.url, '/v1/chat/completions')
    stream(res, replay(payload))
    if (stage === 'complete') stop.abort()
  } catch (error) {
    res.destroy()
    fail(error)
  }
})

async function run(command: string, argv: string[], rpc = false) {
  const child = spawn(command, argv, { cwd, env, detached: true })
  const closed = once(child, 'close')
  child.stdin.on('error', fail)
  child.stderr.pipe(process.stderr, { end: false })
  const timer = setTimeout(() => fail(new Error(`${command} ${argv[0]} timed out`)), rpc ? 45000 : 15000)
  try {
    if (rpc) {
      const send = (type: string, message?: string) => child.stdin.write(`${JSON.stringify({ id: type, type, message })}\n`)
      let prompted = false
      createInterface({ input: child.stdout }).on('line', (line) => {
        try {
          const frame = JSON.parse(line)
          if (frame.type === 'extension_error' || (frame.type === 'response' && !frame.success)) throw new Error(line.slice(-1200))
          if (!prompted && (omp ? frame.type === 'ready' : frame.command === 'get_state')) {
            prompted = true
            send('prompt', `/dossier:build ${args}`)
          }
        } catch (error) {
          fail(error)
        }
      })
      if (!omp) send('get_state')
    } else child.stdout.resume()
    await Promise.race([closed, stopped])
    if (rpc && stage === 'complete') return
    stop.signal.throwIfAborted()
    assert(!rpc && child.exitCode === 0, `${command} ${argv[0]} exited ${child.exitCode ?? child.signalCode}`)
  } finally {
    clearTimeout(timer)
    if (child.pid) {
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch (error) {
        // Keep the original probe failure visible even if cleanup also fails.
        if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
          console.error(`Could not stop process group ${child.pid}`, error)
          process.exitCode = 1
        }
      }
    }
    await closed
  }
}

const interrupt = () => fail(new Error('Interrupted'))
process.once('SIGINT', interrupt)
process.once('SIGTERM', interrupt)
try {
  for (const dir of [agent, env.TMPDIR, join(cwd, '.scratchpad')]) mkdirSync(dir, { recursive: true })
  for (const { file, quote } of fixtures) writeFileSync(join(cwd, file), `${quote}\n`)
  await run('git', ['init', '-q'])
  await run('git', ['add', ...fixtures.map((f) => f.file)])
  await run('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.invalid', 'commit', '-qm', 'Fixture'])
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  assert(address && typeof address !== 'string')
  const smoke = {
    api: 'openai-completions',
    baseUrl: `http://127.0.0.1:${address.port}/v1`,
    apiKey: 'offline-only',
    models: [{ id: 'capture', name: 'Capture', contextWindow: 128000, maxTokens: 4096 }],
  }
  writeFileSync(join(agent, omp ? 'models.yml' : 'models.json'), JSON.stringify({ providers: { smoke } }))
  if (omp) {
    const modelRoles = { default: 'smoke/capture', task: '@default', slow: '@default', smol: '@default' }
    writeFileSync(join(agent, 'config.yml'), JSON.stringify({ modelRoles, skills: { enableSkillCommands: true } }))
  }
  for (const [plugin, dir] of [
    ['dossier', dossier],
    ['whetstone', whetstone],
  ]) {
    await run(process.execPath, [join(import.meta.dirname, 'package-native.ts'), host, plugin, dir])
    await run(executable, omp ? ['plugin', 'link', dir] : ['install', dir])
  }
  const flags = omp
    ? ['--no-ui', '--tools', 'eval,read,write,task,wait']
    : ['--no-approve', '--no-context-files', '--no-mcp', '--no-skills', '--no-prompt-templates', '--tools', 'read,write,whetstone_verify_claims']
  await run(executable, ['--mode', 'rpc', '--offline', '--no-session', '--model', 'smoke/capture', ...flags], true)
  console.log(
    `${host}: /dossier:build expanded with literal arguments; two isolated Whetstone grounders read their files and returned both quotes to the parent (loopback only).`,
  )
} catch (error) {
  console.error(`${host} smoke failed at ${stage} (${requests} HTTP requests)`)
  throw error
} finally {
  server.close()
  server.closeAllConnections()
  rmSync(root, { recursive: true, force: true })
}
