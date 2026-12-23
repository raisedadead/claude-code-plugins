import { randomUUID } from 'node:crypto'
import { verify, type Workflow } from './research.ts'
import { checkCall, checkEvidence, getRole, roleIds } from './roles.ts'

type Model = { provider: string; id: string; name?: string }
type Stream = (model: Model, context: unknown, options?: unknown) => unknown
type Block = { type: string; text?: string }
type Message = { role: string; content: Block[]; stopReason?: string; errorMessage?: string }
type Result = { content: Block[]; details: unknown; isError?: boolean }
type Declaration = { name: string; label: string; description: string; parameters: object }
type ProxyTool = Declaration & { execute(id: string, input: Record<string, unknown>, signal?: AbortSignal): Promise<Result> }
export type Context = {
  model?: Model
  modelRegistry: { streamSimple: Stream }
  sessionManager: { getSessionId(): string }
  tools: readonly Declaration[]
  executeTool(name: string, input: Record<string, unknown>, options: { signal: AbortSignal }): Promise<{ result: Result; isError: boolean }>
}
export type Tool<T> = Declaration & {
  exposure: 'model-only'
  execute(id: string, input: T, signal: AbortSignal | undefined, update: ((result: Result) => void) | undefined, ctx: Context): Promise<Result>
}
type Pi = {
  registerTool<T>(tool: Tool<T>): void
  getActiveTools(): string[]
  on(event: 'session_shutdown', handler: () => void): void
}
export type AgentOptions = {
  sessionId: string
  initialState: { model: Model; systemPrompt: string; messages: Message[]; tools: ProxyTool[]; thinkingLevel: string }
  streamFn: Stream
  finishTurn(): { action: 'end' } | undefined
}
type AgentClass = new (options: AgentOptions) => {
  state: { messages: Message[]; errorMessage?: string }
  prompt(mission: string): Promise<void>
  abort(): void
}
type Invocation = { ctx: Context; signal: AbortSignal; model: Model; available: readonly Declaration[] }
type Assignment = { role: string; mission: string; evidence?: string; resume?: string }
type Thread = { sessionId: string; messages: Message[]; parent: string; provider: string; model: string; role: string; evidence?: string }

const text = { type: 'string', minLength: 1 }
const count = { type: 'integer', minimum: 1 }
const bash =
  'Bash accepts only git rev-parse HEAD, git rev-parse --show-toplevel, git branch --show-current or git diff --no-ext-diff --no-textconv <sha>..<sha>.'

export default function register(pi: Pi, Agent: AgentClass, workflow: Workflow): void {
  const threads = new Map<string, Thread>()
  let lifetime = new AbortController()
  pi.on('session_shutdown', () => {
    lifetime.abort()
    lifetime = new AbortController()
    threads.clear()
  })

  function invocation(ctx: Context, caller?: AbortSignal): Invocation {
    const signal = caller ? AbortSignal.any([caller, lifetime.signal]) : lifetime.signal
    signal.throwIfAborted()
    const model = ctx.model
    if (!model?.id || !model.provider) throw new Error('Select a Pi model before delegating to Whetstone')
    if (/fable/i.test(`${model.provider}/${model.id} ${model.name ?? ''}`)) throw new Error('Whetstone helpers cannot run on Fable')
    const active = pi.getActiveTools()
    const available = ctx.tools.filter(({ name }) => active.includes(name))
    if (!available.some(({ name }) => name === 'read')) throw new Error('Whetstone needs the active Pi read tool')
    return { ctx, signal, model, available }
  }

  async function ask({ ctx, signal, model, available }: Invocation, { role: id, mission, evidence, resume }: Assignment, research: boolean) {
    signal.throwIfAborted()
    const role = getRole(id)
    checkEvidence(role, evidence)
    const parent = ctx.sessionManager.getSessionId()
    const prior = resume === undefined ? undefined : threads.get(resume)
    if (resume !== undefined) {
      if (
        !prior ||
        prior.parent !== parent ||
        prior.role !== id ||
        prior.evidence !== evidence ||
        prior.provider !== model.provider ||
        prior.model !== model.id
      ) {
        throw new Error('Invalid or spent resume handle for this session, role, model and evidence file')
      }
      threads.delete(resume)
    }

    let written = false
    const tools: ProxyTool[] = []
    for (const { name, label, description, parameters } of available) {
      if (!role.tools.includes(name) || (name === 'write' && !evidence)) continue
      tools.push({
        name,
        label,
        description,
        parameters,
        async execute(_, input, childSignal) {
          signal.throwIfAborted()
          if (!pi.getActiveTools().includes(name)) throw new Error(`Pi tool ${name} is no longer active`)
          checkCall(role, name, input, evidence)
          const { result, isError } = await ctx.executeTool(name, input, { signal: childSignal ?? signal })
          if (isError || result.isError) return { ...result, isError: true }
          if (name === 'write') written = true
          return result
        },
      })
    }
    const has = (tool: string) => tools.some(({ name }) => name === tool)
    if (evidence && !has('write')) throw new Error(`${id} needs the active Pi write tool for evidence`)
    const missing = ['bash', 'web_search', 'web_fetch'].filter((name) => !has(name))
    const systemPrompt = [
      role.prompt,
      'Pi constraints override conflicting instructions. Use only the supplied lowercase tools (Glob is find).',
      'Web sources require web_fetch. For each unavailable or refused source, report a gap and omit its verdict. Never invent a citation.',
      evidence ? `Write the evidence to exactly ${JSON.stringify(evidence)} before replying. No other path is allowed.` : 'No file writes are allowed.',
      research ? 'Follow the mission’s JSON output schema instead of the Markdown layout.' : '',
    ].join('\n')
    const capabilities = has('bash') ? bash : ''
    const unavailable = missing.length ? `Unavailable in Pi for this mission: ${missing.join(', ')}.` : ''
    const sessionId = prior?.sessionId ?? randomUUID()
    const previousLength = prior?.messages.length ?? 0
    let turns = 0
    const agent = new Agent({
      sessionId,
      initialState: { model, systemPrompt, tools, messages: prior?.messages ?? [], thinkingLevel: role.effort },
      streamFn: ctx.modelRegistry.streamSimple.bind(ctx.modelRegistry),
      finishTurn: () => (++turns >= role.turns ? { action: 'end' } : undefined),
    })
    const abort = () => agent.abort()
    signal.addEventListener('abort', abort, { once: true })
    try {
      await agent.prompt(`${mission}\n\n${unavailable} ${capabilities}`.trimEnd())
    } finally {
      signal.removeEventListener('abort', abort)
    }
    signal.throwIfAborted()
    const { messages, errorMessage } = agent.state
    const last = messages.at(-1)
    if (errorMessage || last?.errorMessage) throw new Error(errorMessage || last?.errorMessage)
    if (messages.length <= previousLength || last?.role !== 'assistant' || last.stopReason !== 'stop') {
      throw new Error(`${id} ended without a complete reply (${last?.stopReason ?? 'turn limit'})`)
    }
    const reply = last.content
      .filter((part) => part.type === 'text')
      .map((part) => part.text)
      .join('\n')
      .trim()
    if (!reply) throw new Error(`${id} returned an empty reply`)
    if (evidence && !written) throw new Error(`${id} did not successfully write ${evidence}`)
    if (research || prior) return { role: id, reply, evidence }

    const handle = randomUUID()
    if (threads.size >= 8) {
      const [oldest] = threads.keys()
      threads.delete(oldest)
    }
    threads.set(handle, { sessionId, messages, parent, provider: model.provider, model: model.id, role: id, evidence })
    return { role: id, reply, evidence, resume: handle }
  }

  pi.registerTool<Assignment>({
    name: 'whetstone_role',
    label: 'Whetstone specialist',
    exposure: 'model-only',
    description:
      'Run one Whetstone specialist in a fresh context and return its reply. It sees only the mission, not this conversation. Reviewer and security-reviewer review a diff, plan-checker checks a plan, gatherer answers one question with sources, whetstone-doubter looks for where a design breaks, and whetstone-grounder checks claims again. The result holds the reply, the evidence path and, on a first call, a resume handle for one correction.',
    parameters: {
      type: 'object',
      properties: {
        role: { type: 'string', enum: [...roleIds], description: 'The full role name.' },
        mission: {
          ...text,
          description: 'Everything the specialist needs: the question or task, the paths and the commits. With resume, the correction.',
        },
        evidence: {
          ...text,
          description:
            'Absolute path of the one file it may write, in an existing scratch directory. Required for reviewer, security-reviewer and plan-checker.',
        },
        resume: { ...text, description: 'The handle from an earlier call. Works once, with the same session, role, evidence and model.' },
      },
      required: ['role', 'mission'],
      additionalProperties: false,
    },
    async execute(_, input, signal, _update, ctx) {
      const details = await ask(invocation(ctx, signal), input, false)
      return { content: [{ type: 'text', text: JSON.stringify(details) }], details }
    },
  })
  pi.registerTool({
    name: 'whetstone_verify_claims',
    label: 'Whetstone claim verification',
    exposure: 'model-only',
    description:
      'Check claims against their own sources with independent grounders. Pass claims to check them, or only a question to gather claims first. Each claim returns as CONFIRMED, UNSUPPORTED, CONTRADICTED, SOURCE-DEAD or UNRULED. UNRULED means nobody checked it, which includes every web source when web_fetch is not active.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        question: { ...text, description: 'The question the claims answer. Required when claims is empty.' },
        scouts: { ...count, description: 'Gatherers to start when there are no claims. Default 2, at most 4.' },
        batch: { ...count, description: 'Claims for each grounder. Default 5, at most 10.' },
        claims: {
          type: 'array',
          items: {
            type: 'object',
            required: ['claim', 'source'],
            properties: { claim: text, source: text, date: { type: 'string' }, primary: { type: 'boolean' } },
            additionalProperties: false,
          },
        },
      },
    },
    async execute(_, input, signal, update, ctx) {
      const current = invocation(ctx, signal)
      const dispatch = async (role: string, mission: string) => (await ask(current, { role, mission }, true)).reply
      const log = (message: string) => update?.({ content: [{ type: 'text', text: message }], details: {} })
      const web = current.available.some(({ name }) => name === 'web_fetch')
      const details = await verify(workflow, input, dispatch, log, current.signal, web)
      return { content: [{ type: 'text', text: JSON.stringify(details) }], details, isError: !!details.error }
    },
  })
}
