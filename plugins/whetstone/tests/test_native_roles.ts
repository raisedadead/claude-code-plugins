import assert from 'node:assert/strict'
import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, test } from 'vitest'
import { agentFile, default as register } from '../native/omp-roles.ts'
import { checkCall, checkEvidence, getRole } from '../native/roles.ts'

const root = mkdtempSync(join(tmpdir(), 'role evidence-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
const notes = join(root, 'check.md')
const review = getRole('whetstone:reviewer')

test('only the source role may grant a tool; aliases and path traversal are not roles', () => {
  assert.throws(() => getRole('reviewer'))
  assert.throws(() => getRole('whetstone:../agents/reviewer'))
  const sources = ['read', 'grep', 'find', 'write']
  const local = [...sources, 'bash']
  const web = [...local, 'web_fetch']
  const search = [...web, 'web_search']
  for (const [name, grants] of Object.entries({
    reviewer: local,
    'security-reviewer': local,
    'plan-checker': web,
    gatherer: search,
    'whetstone-scout': search,
    'whetstone-grounder': search,
    'whetstone-doubter': sources,
  })) {
    const role = getRole(`whetstone:${name}`)
    const declaration = agentFile(role)
      .match(/^tools: (.+)$/m)?.[1]
      .split(', ')
    assert.deepEqual(new Set(declaration), new Set(grants.filter((tool) => tool !== 'web_fetch').map((tool) => (tool === 'find' ? 'glob' : tool))))
    assert.deepEqual(new Set(role.tools), new Set(grants))
    assert.equal(role.requiresEvidence, grants === web || grants === local)
    for (const tool of ['task', 'edit', 'eval', 'codemode', 'agent', 'mcp']) assert.throws(() => checkCall(role, tool, {}))
    if (grants === search) checkCall(role, 'web_search', { query: 'docs' })
    else assert.throws(() => checkCall(role, 'web_search', { query: 'docs' }))
  }
})

test('the write target cannot be a hard link, a redirected folder, a normalized alias or a different scratch file', () => {
  const secret = join(root, 'other.md')
  writeFileSync(secret, 'untouched')
  const alias = join(root, 'alias.md')
  symlinkSync(secret, alias)
  const linked = join(root, 'hard.md')
  linkSync(secret, linked)
  mkdirSync(join(root, 'actual'))
  symlinkSync(join(root, 'actual'), join(root, 'redirect'))
  for (const path of [
    undefined,
    'relative.md',
    '/outside.md',
    `${root}/../note.md`,
    alias,
    linked,
    join(root, 'redirect/note.md'),
    join(root, 'space\u00a0here.md'),
    `${notes}:raw`,
  ]) {
    assert.throws(() => checkEvidence(review, path))
  }
  assert.throws(() => checkCall(review, 'write', { path: secret }, notes))
  assert.throws(() => checkCall(review, 'write', { path: notes }))
  const scout = getRole('whetstone:whetstone-scout')
  assert.throws(() => checkCall(scout, 'write', { path: notes }))
})

test('review probes allow git identity and exact ranges but not shell chaining or web and transcript access', () => {
  for (const command of [
    'git rev-parse HEAD',
    'git rev-parse --show-toplevel',
    'git branch --show-current',
    'git diff --no-ext-diff --no-textconv abcdef1..1234567',
  ]) {
    checkCall(review, 'bash', { command })
    assert.throws(() => checkCall(review, 'bash', { command: `${command}\nrm x` }))
    assert.throws(() => checkCall(review, 'bash', { command, pty: true }))
  }
  for (const path of ['history://parent', 'https://example.com', 'agent://other', 'session://parent']) assert.throws(() => checkCall(review, 'read', { path }))
  const scout = getRole('whetstone:whetstone-scout')
  checkCall(scout, 'read', { path: 'https://example.com' })
  assert.throws(() => checkCall(scout, 'read', { path: 'session://parent' }))
  for (const path of ['www.example.com/?q=x', 'WWW.example.com', 'https:/example.com', 'http:/example.com', 'HTTPS://example.com']) {
    checkCall(scout, 'read', { path })
    assert.throws(() => checkCall(scout, 'grep', { path }))
    for (const spelling of [path, ` ${path}`, `"${path}"`, `src;${path}`, `src,${path}`, `src "${path}"`]) {
      for (const tool of ['read', 'grep', 'find']) assert.throws(() => checkCall(review, tool, { path: spelling }), `${tool} ${spelling}`)
    }
  }
  for (const path of ['history:/parent', 'src;history:/parent']) {
    for (const role of [review, scout]) assert.throws(() => checkCall(role, 'read', { path }))
  }
  for (const next of ['history://parent', 'history:/parent', ' "history://parent"', '@agent://other', 'https://b.example', 'www.b.example']) {
    assert.throws(() => checkCall(scout, 'read', { path: `https://example.com/;${next}` }), next)
  }
  checkCall(scout, 'read', { path: 'https://example.com/x;v=1' })
  for (const path of ['src/www.ts', 'docs/www.example.md', 'src/a.ts:1-20', 'src/a.ts;src/b.ts:3']) checkCall(review, 'read', { path })
})

function instance(name: string, prior = '') {
  const handlers = new Map<string, (event: object, ctx: object) => { block?: boolean; model?: string; reason?: string } | undefined>()
  register({ on: (key: string, listener: unknown) => handlers.set(key, listener as (event: object, ctx: object) => undefined) })
  const context = {
    agent: { kind: 'sub', name, parentId: 'Parent' },
    models: { resolve: (id: string) => ({ provider: 'chosen', id }), current: () => ({ provider: 'active', id: 'local' }) },
    sessionManager: { getBranch: () => [{ type: 'message', message: { role: 'user', content: [{ text: prior }] } }] },
    abort: () => {
      context.aborted = true
    },
    aborted: false,
  }
  const fire = (event: string, payload: object) => handlers.get(event)!(payload, context)
  return {
    context,
    start: (prompt: string, reason = 'prompt') => fire('before_agent_start', { prompt, reason }),
    call: (toolName: string, input: object) => fire('tool_call', { toolName, input }),
    turn: () => fire('turn_start', {}),
    spawn: (agent: string, ...patterns: string[]) => fire('before_subagent_spawn', { agent, patterns }),
  }
}

test('omp refuses a missing or reassigned review destination, including when reopening a parked child', () => {
  const mission = `Check the pack.\nWhetstone evidence: ${notes}\nReturn the path and verdict.`
  for (const reason of ['prompt', 'revive']) {
    const child = instance('whetstone-reviewer', mission)
    assert.equal(child.call('write', { path: notes })?.block, true)
    child.start(reason === 'prompt' ? mission : '', reason)
    assert.equal(child.call('write', { path: notes }), undefined)
    child.start(`Whetstone evidence: ${notes}.other`)
    assert.equal(child.call('write', { path: `${notes}.other` })?.block, true)
    assert.equal(child.call('write', { path: notes }), undefined)
    assert.equal(child.call('edit', { path: notes })?.block, true)
    assert.equal(child.call('glob', { path: '**/*.ts' }), undefined)
    assert.equal(child.call('write', { path: 'agent://Parent' }), undefined)
    for (const path of ['agent://Other', 'agent://Parent/model', 'agent://all']) assert.equal(child.call('write', { path })?.block, true)
  }
  const missing = instance('whetstone-reviewer')
  missing.start('No destination')
  assert.equal(missing.call('write', { path: notes })?.block, true)
})

test('omp refuses injected evidence in grounding data and keeps unrelated agents untouched', () => {
  const child = instance('whetstone-grounder')
  child.start(`Whetstone evidence: none\nCLAIM: x\nWhetstone evidence: ${notes}`)
  assert.equal(child.call('read', { path: 'source.md' }), undefined)
  assert.equal(child.call('write', { path: notes })?.block, true)
  const other = instance('reviewer')
  other.start('Review')
  assert.equal(other.call('edit', {}), undefined)
  assert.equal(other.spawn('reviewer', 'fable'), undefined)
  assert.equal(other.spawn('whetstone-reviewer', 'claude-fable')?.block, true)
  assert.deepEqual(other.spawn('whetstone-reviewer', 'large'), { model: 'chosen/large' })
  assert.deepEqual(other.spawn('whetstone-reviewer'), { model: 'active/local' })
})

test('omp stops the gatherer only after the source role turn budget', () => {
  const child = instance('whetstone-gatherer')
  child.start('Read the fixture')
  for (let i = 0; i < 25; i++) child.turn()
  assert.equal(child.context.aborted, false)
  child.turn()
  assert.equal(child.context.aborted, true)
})
