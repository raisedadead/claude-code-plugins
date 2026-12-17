import { checkCall, checkEvidence, getRole, type Role, roleIds } from './roles.ts'

export function ompName(id: string): string {
  return id.replace(/^whetstone:(?:whetstone-)?/, 'whetstone-')
}

const roles = new Map<string, string>()
for (const id of roleIds) roles.set(ompName(id), id)

export function agentFile(role: Role): string {
  const model = role.model === 'opus' ? '@slow' : role.model === 'haiku' ? '@smol' : '@task'
  // omp uses read for HTTP as well as files. The tool filter below distinguishes them.
  const tools = role.tools.filter((name) => name !== 'web_fetch').map((name) => (name === 'find' ? 'glob' : name))
  return `---
name: ${ompName(role.id)}
description: ${JSON.stringify(role.description)}
model: "${model}"
thinkingLevel: ${role.effort}
tools: ${tools.join(', ')}
spawns: []
mcp: []
skills: []
memory: false
readSummarize: false
---
${role.prompt}

Native tools: use glob for Glob, read for Read and permitted WebFetch. Only git rev-parse HEAD, git rev-parse --show-toplevel, git branch --show-current and git diff --no-ext-diff --no-textconv <sha>..<sha> are available through bash. A file write requires the exact absolute Whetstone evidence path supplied at dispatch. For a correction requested by the parent, send the corrected reply using write to that parent's agent:// address. Name unavailable probes; give no ruling on unchecked sources. A requested workflow JSON schema takes precedence over prose formatting.
`
}

type Block = { block: true; reason: string } | undefined
type Model = { provider: string; id: string; name?: string }
type Context = {
  agent: { kind: string; name: string; parentId?: string }
  models: { resolve(pattern: string): Model | undefined; current(): Model | undefined }
  sessionManager: { getBranch(): { type: string; message?: { role: string; content: string | { text?: string }[] } }[] }
  abort(): void
}
type Tool = { toolName: string; input: Record<string, unknown> }
type Host = {
  on(event: 'before_subagent_spawn', handle: (event: { agent: string; patterns: string[] }, ctx: Context) => Block | { model: string }): void
  on(event: 'before_agent_start', handle: (event: { prompt: string; reason: string }, ctx: Context) => void): void
  on(event: 'turn_start', handle: (event: unknown, ctx: Context) => void): void
  on(event: 'tool_call', handle: (event: Tool, ctx: Context) => Block): void
}

function initialMission(context: Context): string {
  const first = context.sessionManager.getBranch().find((entry) => entry.type === 'message' && entry.message?.role === 'user')?.message?.content
  return typeof first === 'string' ? first : (first?.map((part) => part.text).join('\n') ?? '')
}

export default function register(host: Host): void {
  host.on('before_subagent_spawn', ({ agent, patterns }, ctx) => {
    if (!roles.has(agent)) return
    const model = patterns.length ? ctx.models.resolve(patterns[0]) : ctx.models.current()
    if (!model || /fable/i.test(`${model.provider}/${model.id} ${model.name ?? ''}`)) return { block: true, reason: `No eligible model for ${agent}` }
    return { model: `${model.provider}/${model.id}` }
  })

  // omp binds a new extension instance per child. A wake must not reassign its file.
  let role: Role | undefined
  let evidence: string | undefined
  let turns = 0
  host.on('before_agent_start', ({ prompt, reason }, ctx) => {
    const id = roles.get(ctx.agent.name)
    if (!id || role || ctx.agent.kind !== 'sub') return
    role = getRole(id)
    const mission = reason === 'revive' ? initialMission(ctx) : prompt
    const paths = [...mission.matchAll(/^Whetstone evidence: (.+)$/gm)]
    if (paths.length === 1 && paths[0][1] !== 'none') evidence = paths[0][1]
  })
  host.on('turn_start', (_, ctx) => {
    if (role && ++turns > role.turns) ctx.abort()
  })
  host.on('tool_call', ({ toolName, input }, ctx) => {
    if (ctx.agent.kind !== 'sub' || !roles.has(ctx.agent.name)) return
    if (!role) return { block: true, reason: 'No Whetstone mission' }
    try {
      checkEvidence(role, evidence)
      // A woken child replies through write. This is an address, not a second file grant.
      if (toolName === 'write' && ctx.agent.parentId && input.path === `agent://${ctx.agent.parentId}`) return
      if (toolName !== 'yield') checkCall(role, toolName === 'glob' ? 'find' : toolName, input, evidence)
    } catch (error) {
      return { block: true, reason: String(error) }
    }
  })
}
