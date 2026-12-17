import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'vitest'
import register, { type AgentOptions, type Context, type Tool } from '../native/pi-roles.ts'
import { getRole } from '../native/roles.ts'
import { nativeWorkflow } from './native_workflow.ts'

const workflow = await nativeWorkflow()

type Message = AgentOptions['initialState']['messages'][number]
type Turn = (options: AgentOptions, mission: string, signal: AbortSignal) => string | Message | Promise<string>
const model = { provider: 'local', id: 'selected' }
const question = { role: 'whetstone:gatherer', mission: 'Where is the parser?' }
const review = { role: 'whetstone:reviewer', mission: 'Read the diff.', evidence: `/tmp/check-${randomUUID()}.md` }

function fixture(turn: Turn) {
  const registered = new Map<string, Tool<unknown>>()
  const calls: string[] = []
  const active = new Set(['read', 'write', 'bash', 'grep', 'find', 'edit', 'whetstone_role'])
  let shutdown!: () => void
  const ctx: Context = {
    model,
    modelRegistry: {
      streamSimple() {
        return this
      },
    },
    sessionManager: { getSessionId: () => 'parent' },
    tools: [...active, 'web_fetch'].map((name) => ({ name, label: name, description: name, parameters: {}, execute: () => assert.fail('raw tool called') })),
    async executeTool(name, input) {
      calls.push(`${name}:${input.path ?? input.command}`)
      return { result: { content: [{ type: 'text', text: 'ok' }], details: {} }, isError: false }
    },
  }
  class Agent {
    options: AgentOptions
    state: { messages: Message[] }
    controller = new AbortController()
    constructor(options: AgentOptions) {
      this.options = options
      this.state = { messages: options.initialState.messages.slice() }
    }
    async prompt(mission: string) {
      const reply = await turn(this.options, mission, this.controller.signal)
      this.state.messages.push({ role: 'user', content: [{ type: 'text', text: mission }] })
      this.state.messages.push(typeof reply === 'string' ? { role: 'assistant', stopReason: 'stop', content: [{ type: 'text', text: reply }] } : reply)
    }
    abort() {
      this.controller.abort()
    }
  }
  register(
    {
      getActiveTools: () => [...active],
      registerTool: (tool) => registered.set(tool.name, tool),
      on: (_, handler) => (shutdown = handler),
    },
    Agent,
    workflow,
  )
  async function call(input: object, context = ctx, signal?: AbortSignal) {
    const tool = registered.get('whetstone_role')
    assert.ok(tool)
    const result = await tool.execute('parent-call', input, signal, undefined, context)
    assert.ok(result.content[0].text)
    const answer: { role: string; reply: string; evidence?: string; resume?: string } = JSON.parse(result.content[0].text)
    return answer
  }
  return { ctx, call, calls, active, shutdown, registered }
}

function proxy(options: AgentOptions, name: string) {
  const tool = options.initialState.tools.find((candidate) => candidate.name === name)
  assert.ok(tool, `missing ${name}`)
  return tool.execute
}

test('Pi runs the requested role alone on the selected model, with its own turn budget and no ambient grants', async () => {
  const role = getRole('whetstone:whetstone-doubter')
  const host = fixture(async (options, mission, signal) => {
    const state = options.initialState
    assert.notEqual(options.sessionId, 'parent')
    assert.deepEqual(state.messages, [])
    assert.equal(state.model, model)
    assert.equal(options.streamFn(model, {}), host.ctx.modelRegistry)
    assert.equal(state.thinkingLevel, role.effort)
    assert.ok(state.systemPrompt.startsWith(role.prompt))
    assert.match(mission, /^SUBTRACTION MISSION/)
    assert.deepEqual(state.tools.map(({ name }) => name).sort(), ['find', 'grep', 'read'])
    await proxy(options, 'read')('child', { path: 'plan.md' }, signal)
    host.active.delete('read')
    await assert.rejects(proxy(options, 'read')('child', { path: 'other.md' }), /active/)
    for (let i = 1; i < role.turns; i++) assert.equal(options.finishTurn(), undefined)
    assert.deepEqual(options.finishTurn(), { action: 'end' })
    return 'one cut'
  })
  const result = await host.call({ role: role.id, mission: 'SUBTRACTION MISSION\nRead plan.md' })
  assert.equal(result.role, role.id)
  assert.equal(result.reply, 'one cut')
  assert.deepEqual(host.calls, ['read:plan.md'])
})

test('Pi refuses missing capabilities, unknown roles and Fable before any child request', async () => {
  const { call, ctx, active, registered } = fixture(() => assert.fail('no child should start'))
  await assert.rejects(call(question, { ...ctx, model: undefined }), /model/)
  const fable = { ...ctx, model: { ...model, name: 'Claude FABLE' } }
  await assert.rejects(call(question, fable), /Fable/)
  const verify = registered.get('whetstone_verify_claims')
  assert.ok(verify)
  await assert.rejects(verify.execute('verify', { question: 'Why?' }, undefined, undefined, fable), /Fable/)
  await assert.rejects(call({ ...question, role: 'other:gatherer' }), /Unknown/)
  await assert.rejects(call({ ...review, evidence: undefined }), /evidence/)
  active.delete('write')
  await assert.rejects(call(review), /write/)
  await assert.rejects(call(question, { ...ctx, tools: [] }), /read/)
  active.delete('read')
  await assert.rejects(call(question), /read/)
})

test('Pi verifies each batch in a fresh child, with no review state or notes grants', async () => {
  const children = new Set<string>()
  const { ctx, registered } = fixture((options, mission) => {
    children.add(options.sessionId)
    assert.equal(options.initialState.messages.length, 0)
    assert.equal(
      options.initialState.tools.some((tool) => tool.name === 'write'),
      false,
    )
    assert.match(mission, /1\. CLAIM:/)
    return JSON.stringify({ verdicts: [{ id: 1, quote: 'A', verdict: 'CONFIRMED', why: 'A is in the source' }] })
  })
  const tool = registered.get('whetstone_verify_claims')
  assert.ok(tool)
  const claims = [
    { claim: 'A', source: 'a.ts:1' },
    { claim: 'A', source: 'https://example.com' },
  ]
  const updates: string[] = []
  const result = await tool.execute('verify', { claims, batch: 1 }, undefined, (update) => updates.push(update.content[0].text ?? ''), ctx)
  assert.equal(children.size, 2)
  assert.deepEqual(JSON.parse(result.content[0].text ?? '').tally, { CONFIRMED: 1, UNRULED: 1 })
  assert.equal(
    updates.some((line) => line.includes('"CONFIRMED":2')),
    false,
  )
})

test('Pi distinguishes missing scout evidence from a missing ruling and preserves the first cited source', async () => {
  let scouts = 0
  const grounded: string[] = []
  const { ctx, registered } = fixture((_, mission) => {
    if (mission.includes('Search angle:')) {
      if (++scouts === 1) throw new Error('provider unavailable')
      if (scouts === 2) return JSON.stringify({ claims: [], gaps: ['old defaults'] })
      const row = { claim: 'Changed default', source: `source-${scouts}`, primary: true, date: '' }
      return JSON.stringify({ claims: [row] })
    }
    grounded.push(mission)
    return JSON.stringify({ verdicts: [] })
  })
  const tool = registered.get('whetstone_verify_claims')
  assert.ok(tool)
  const run = (args: object) => tool.execute('check', args, undefined, undefined, ctx)
  assert.equal((await run({})).isError, true)
  const empty = await run({ question: 'Which default?' })
  assert.equal(empty.isError, true)
  assert.deepEqual(JSON.parse(empty.content[0].text ?? '').gaps, ['old defaults'])
  assert.deepEqual(grounded, [])
  const result = await run({ question: 'Which default?' })
  assert.equal(result.isError, false)
  assert.deepEqual(JSON.parse(result.content[0].text ?? '').tally, { UNRULED: 1 })
  assert.equal(grounded.length, 1)
  assert.match(grounded[0], /SOURCE: source-3/)
  assert.doesNotMatch(grounded[0], /source-4/)
})

test('Pi excludes inactive web tools, withholds unassigned writes and propagates nested refusals to the child', async () => {
  const { ctx, call, active } = fixture(async (options, mission) => {
    const names = options.initialState.tools.map(({ name }) => name)
    for (const name of ['write', 'web_fetch', 'bash']) assert.ok(!names.includes(name))
    assert.match(mission, /web_fetch/)
    assert.match(mission, /bash/)
    const response = await proxy(options, 'read')('read', { path: 'private' })
    assert.equal(response.isError, true)
    return 'no accessible source'
  })
  active.delete('bash')
  ctx.executeTool = async () => ({ result: { content: [{ type: 'text', text: 'refused' }], details: {} }, isError: true })
  assert.equal((await call(question)).reply, 'no accessible source')
})

test('Pi requires a successful host write to the named file, not the child’s assertion or an earlier write', async () => {
  await assert.rejects(fixture(() => review.evidence).call(review), /did not successfully write/)
  const { ctx, call, calls } = fixture(async (options) => {
    const write = proxy(options, 'write')
    await assert.rejects(write('wrong', { path: `${review.evidence}.other`, content: 'x' }), /assigned evidence/)
    await assert.rejects(proxy(options, 'bash')('bad', { command: 'git rev-parse HEAD && touch x' }), /Only git/)
    await proxy(options, 'bash')('branch', { command: 'git rev-parse HEAD' })
    await write('file', { path: review.evidence, content: 'a finding' })
    return 'file written'
  })
  const first = await call(review)
  assert.equal(first.evidence, review.evidence)
  assert.deepEqual(calls, ['bash:git rev-parse HEAD', `write:${review.evidence}`])
  ctx.executeTool = async (name) => ({ result: { content: [], details: {} }, isError: name === 'write' })
  await assert.rejects(call({ ...review, resume: first.resume }), /did not successfully write/)
})

test('Pi allows one bound correction with the original transcript and fresh invocation permissions', async () => {
  const sessions: string[] = []
  const { call, calls, ctx } = fixture(async (options) => {
    sessions.push(options.sessionId)
    const previous = options.initialState.messages.at(-1)
    await proxy(options, 'write')('file', { path: review.evidence, content: 'a finding' })
    return previous ? `corrected ${previous.content[0].text}` : 'initial'
  })
  const { resume } = await call(review)
  assert.ok(resume && resume !== sessions[0])
  const correction = { ...review, resume, mission: 'Correct the finding.' }
  await assert.rejects(call({ ...correction, role: question.role }), /resume/)
  await assert.rejects(call({ ...correction, evidence: `${review.evidence}.other` }), /resume/)
  await assert.rejects(call(correction, { ...ctx, sessionManager: { getSessionId: () => 'other' } }), /resume/)
  await assert.rejects(call(correction, { ...ctx, model: { ...model, id: 'other' } }), /resume/)
  await assert.rejects(call(correction, { ...ctx, model: { ...model, provider: 'other' } }), /resume/)
  const next = call(correction, {
    ...ctx,
    async executeTool(name) {
      calls.push(`second:${name}`)
      return { result: { content: [], details: {} }, isError: false }
    },
  })
  await assert.rejects(call(correction), /resume/)
  const revised = await next
  assert.equal(revised.reply, 'corrected initial')
  assert.equal(revised.resume, undefined)
  assert.equal(sessions[1], sessions[0])
  assert.deepEqual(calls, [`write:${review.evidence}`, 'second:write'])
  await assert.rejects(call(correction), /resume/)
})

test('Pi bounds saved transcripts and forgets them on shutdown', async () => {
  const { call, shutdown } = fixture(({ sessionId }) => sessionId)
  const oldest = await call(question)
  for (let i = 0; i < 16; i++) await call(question)
  const newest = await call(question)
  assert.notEqual(newest.reply, oldest.reply)
  await assert.rejects(call({ ...question, resume: oldest.resume }), /resume/)
  shutdown()
  await assert.rejects(call({ ...question, resume: newest.resume }), /resume/)
})

test('Pi propagates provider failures, incomplete replies and caller cancellation', async () => {
  const error = fixture(() => ({ role: 'assistant', content: [], stopReason: 'error', errorMessage: 'provider unavailable' }))
  await assert.rejects(error.call(question), /provider unavailable/)
  const partial = fixture(() => ({ role: 'assistant', content: [{ type: 'text', text: 'partial' }], stopReason: 'length' }))
  await assert.rejects(partial.call(question), /length/)
  await assert.rejects(fixture(() => ' ').call(question), /empty reply/)
  const caller = new AbortController()
  const { call, ctx } = fixture(async (options, _, signal) => {
    await proxy(options, 'read')('probe', { path: 'file' }, signal)
    return 'stale result'
  })
  ctx.executeTool = async (_, _input, { signal }) => {
    caller.abort(new Error('cancelled'))
    assert.equal(signal.aborted, true)
    return { result: { content: [], details: {} }, isError: false }
  }
  await assert.rejects(call(question, ctx, caller.signal), /cancelled/)
  await assert.rejects(call(question, ctx, caller.signal), /cancelled/)
})
