import { lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const directory = fileURLToPath(new URL('../agents/', import.meta.url))
export const roleIds = new Set(
  readdirSync(directory)
    .filter((name) => name.endsWith('.md'))
    .map((name) => `whetstone:${name.slice(0, -3)}`),
)
const definitions = new Map<string, Role>()
const tools = new Map(
  Object.entries({ Read: 'read', Grep: 'grep', Glob: 'find', Bash: 'bash', Write: 'write', WebFetch: 'web_fetch', WebSearch: 'web_search' }),
)
export type Role = {
  id: string
  description: string
  prompt: string
  model: string
  effort: string
  turns: number
  tools: string[]
  requiresEvidence: boolean
}

// The shipped flat fields are the contract. An unrecognised grant is a build error, not a wildcard.
export function getRole(id: string): Role {
  if (!roleIds.has(id)) throw new Error(`Unknown Whetstone role: ${id}`)
  const cached = definitions.get(id)
  if (cached) return cached
  const name = id.slice('whetstone:'.length)
  const source = readFileSync(join(directory, `${name}.md`), 'utf8')
  const end = source.indexOf('\n---\n')
  const header = source.slice(0, end)
  function field(key: string): string {
    const value = new RegExp(`^${key}: (.+)$`, 'm').exec(header)?.[1]
    if (!value) throw new Error(`Missing ${key} in ${id}`)
    return value
  }
  if (end < 0 || field('name') !== name) throw new Error(`Invalid role definition: ${id}`)
  const grants = field('tools')
    .split(', ')
    .map((grant) => {
      const tool = tools.get(grant)
      if (!tool) throw new Error(`Unknown ${id} tool: ${grant}`)
      return tool
    })
  const role = {
    id,
    description: field('description'),
    prompt: source.slice(end + 5).trim(),
    model: field('model'),
    effort: field('effort'),
    turns: Number(/^maxTurns: (\d+)$/m.exec(header)?.[1] ?? 150),
    tools: grants,
    requiresEvidence: ['reviewer', 'security-reviewer', 'plan-checker'].includes(name),
  }
  definitions.set(id, role)
  return role
}

function scratch(file: string): boolean {
  const base = file.replace(/^\/private\/var\//, '/var/').replace(/^\/private\/tmp\//, '/tmp/')
  if (base.includes('/.scratchpad/') || /^\/(?:tmp|var\/(?:tmp|folders))\//.test(base)) return true
  const jobs = join(homedir(), '.claude/jobs/')
  return file.startsWith(jobs) && /^[^/]+\/tmp\//.test(file.slice(jobs.length))
}

export function checkEvidence(role: Role, path?: string): void {
  if (path === undefined && !role.requiresEvidence) return
  // Require an existing directory. Reject aliases that the host's path parser would rewrite.
  if (
    !path ||
    !isAbsolute(path) ||
    normalize(path) !== path ||
    path.endsWith(sep) ||
    /[:\p{Cc}\u00a0\u2000-\u200a\u202f\u205f\u3000]/u.test(path) ||
    !scratch(path)
  ) {
    throw new Error(`${role.id} needs an absolute evidence file under a scratch directory`)
  }
  const parent = dirname(path)
  const canonical = realpathSync(parent)
  const file = lstatSync(path, { throwIfNoEntry: false })
  // macOS exposes /tmp and /var via /private. No other redirect is part of the grant.
  if ((canonical !== parent && !(/^\/(tmp|var)(\/|$)/.test(parent) && canonical === `/private${parent}`)) || (file && (!file.isFile() || file.nlink !== 1))) {
    throw new Error('Evidence path must not redirect to another file')
  }
}

const gitRead = /^git (?:rev-parse (?:HEAD|--show-toplevel)|branch --show-current|diff --no-ext-diff --no-textconv [0-9a-f]{7,40}\.\.[0-9a-f]{7,40})$/

// security: omp also fetches www. and one-slash URLs, and splits path lists. https://github.com/can1357/oh-my-pi/blob/v19.8.6/packages/coding-agent/src/tools/details/read.ts#L249-L251
const uri = /:\/\/|(?:^|[\s"',;@])(?:[a-z][\w+.-]+:\/|www\.)/i
const webUrl = /^(?:https?:\/|www\.)/i
const uriInList = /;[\s"'@]*(?:[a-z][\w+.-]*:\/|www\.)/i

export function checkCall(role: Role, name: string, input: Record<string, unknown>, evidence?: string): void {
  if (!role.tools.includes(name)) throw new Error(`${role.id} cannot call ${name}`)
  if (name === 'write') {
    if (!evidence || input.path !== evidence) throw new Error('Only the assigned evidence file may be written')
    checkEvidence(role, evidence)
  } else if (name === 'bash') {
    if (typeof input.command !== 'string' || !gitRead.test(input.command) || input.name || input.pty || input.notify || input.ready) {
      throw new Error(
        'Only git rev-parse HEAD, git rev-parse --show-toplevel, git branch --show-current and git diff --no-ext-diff --no-textconv <sha>..<sha> are available',
      )
    }
  } else if (typeof input.path === 'string' && uri.test(input.path)) {
    if (name !== 'read' || !role.tools.includes('web_fetch') || !webUrl.test(input.path) || uriInList.test(input.path)) {
      throw new Error('This role cannot read that URI')
    }
  }
}
