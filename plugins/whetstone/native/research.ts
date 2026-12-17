type Result = {
  question?: string
  claims?: { claim: string; source: string; date: string; primary: boolean; verdict: string; quote: string; why: string }[]
  gaps?: string[]
  tally?: Record<string, number>
  error?: string
}

type AgentOptions = {
  agentType: string
  label: string
  schema: { properties: { verdicts?: { items: { properties: { verdict: { enum: string[] } } } } } }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function claim(row: unknown, gathered: boolean): boolean {
  return (
    record(row) &&
    text(row.claim) &&
    text(row.source) &&
    (typeof row.date === 'string' || (!gathered && row.date === undefined)) &&
    (typeof row.primary === 'boolean' || (!gathered && row.primary === undefined))
  )
}

function validate(input: unknown): string | undefined {
  if (!record(input)) return 'verify-claims needs args.question or args.claims[]'
  if (input.question !== undefined && !text(input.question)) return 'args.question must be a non-empty string'
  if (input.claims !== undefined && (!Array.isArray(input.claims) || !input.claims.every((row) => claim(row, false)))) {
    return 'args.claims must contain a claim and source per row, with optional string date and boolean primary'
  }
  for (const key of ['scouts', 'batch']) {
    const n = input[key]
    if (n !== undefined && (typeof n !== 'number' || !Number.isInteger(n) || n < 1)) return `args.${key} must be a positive integer`
  }
}

export type Workflow = (
  input: unknown,
  agent: (mission: string, options: AgentOptions) => Promise<unknown>,
  parallel: (tasks: (() => Promise<unknown>)[]) => Promise<unknown[]>,
  log: (message: string) => void,
  phase: (name: string) => void,
) => Promise<Result>

export async function verify(
  verifyClaims: Workflow,
  input: unknown,
  dispatch: (role: string, mission: string) => Promise<string>,
  log: (message: string) => void,
  signal?: AbortSignal,
  canFetch = true,
): Promise<Result> {
  signal?.throwIfAborted()
  if (typeof input === 'string') {
    const raw = input.trim()
    try {
      input = JSON.parse(raw)
    } catch {
      if (raw.startsWith('{') || raw.startsWith('[')) return { error: 'verify-claims received malformed JSON' }
      input = { question: input }
    }
  }
  const error = validate(input)
  if (error) return { error }

  async function agent(mission: string, { agentType, label, schema }: AgentOptions) {
    const format = `Return only JSON in your final reply, without Markdown or commentary, matching this schema:\n${JSON.stringify(schema)}`
    let reply: unknown
    try {
      const answer = await dispatch(agentType, `${mission}\n\n${format}`)
      signal?.throwIfAborted()
      const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(answer.trim())
      reply = JSON.parse(fenced?.[1] ?? answer)
    } catch (failure) {
      signal?.throwIfAborted()
      log(`${label} failed: ${failure instanceof Error ? failure.message : String(failure)}`)
      return null
    }
    const verdicts = schema.properties.verdicts
    const key = verdicts ? 'verdicts' : 'claims'
    const report = record(reply) ? reply : undefined
    const entries = report?.[key]
    const reported = report?.gaps
    const gaps = Array.isArray(reported) ? reported.filter((gap) => typeof gap === 'string') : []
    if (!Array.isArray(entries)) {
      log(`${label} returned no ${key} array`)
      return gaps.length ? { [key]: [], gaps } : null
    }
    const rows = entries.filter((row: unknown) => {
      if (!verdicts) return claim(row, true)
      return (
        record(row) &&
        Number.isInteger(row.id) &&
        typeof row.verdict === 'string' &&
        verdicts.items.properties.verdict.enum.includes(row.verdict) &&
        text(row.quote) &&
        typeof row.why === 'string'
      )
    })
    if (rows.length !== entries.length || (reported !== undefined && (!Array.isArray(reported) || gaps.length !== reported.length))) {
      log(`${label} returned invalid ${key} or gaps; keeping only valid entries`)
    }
    return { [key]: rows, gaps }
  }

  async function parallel(tasks: (() => Promise<unknown>)[]) {
    const results: unknown[] = []
    let next = 0
    async function worker() {
      while (next < tasks.length) {
        signal?.throwIfAborted()
        const index = next++
        results[index] = await tasks[index]()
      }
    }
    await Promise.all(Array.from({ length: Math.min(tasks.length, 4) }, worker))
    return results
  }

  // A host without fetch can still check local claims. Don't emit a provisional tally before that filter.
  const progress = (line: string) => {
    if (canFetch || !line.startsWith('verdicts:')) log(line)
  }
  const result = await verifyClaims(input, agent, parallel, progress, log)
  signal?.throwIfAborted()
  if (!canFetch && result.claims && result.tally) {
    // A missing host capability invalidates that source, not its whole batch.
    for (const row of result.claims) {
      if (row.verdict === 'UNRULED' || !/https?:\/\//i.test(row.source)) continue
      if (--result.tally[row.verdict] === 0) delete result.tally[row.verdict]
      result.tally.UNRULED = (result.tally.UNRULED ?? 0) + 1
      row.verdict = 'UNRULED'
      row.quote = ''
      row.why = 'the host provides no active web_fetch tool'
    }
    log(`verdicts: ${JSON.stringify(result.tally)}`)
  }
  return result
}
