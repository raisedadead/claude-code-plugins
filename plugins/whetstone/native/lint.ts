import { readdir, readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { createSkillReminder } from '../hooks/skill-lint.ts'

type Block = { type: string; text?: string }
type Result = { content: Block[]; structuredContent?: unknown }
type Event = Result & { toolName: string; input: Record<string, unknown>; isError: boolean; details?: unknown }

type Context = { cwd: string; sessionManager?: { getSessionId(): string } }

export type Handler = (event: Event, context: Context) => Promise<Result | undefined>
export type Host = { on(name: 'tool_result', handler: Handler): void }

const files = {
  read: (path: string) => readFile(path, 'utf8'),
  list: (folder: string) => readdir(folder, { withFileTypes: true }),
}

export function registerLint(host: Host, targets: (event: Event) => Iterable<string>): void {
  const remind = createSkillReminder()
  host.on('tool_result', async (event, { cwd, sessionManager }) => {
    if (event.isError || (event.toolName !== 'write' && event.toolName !== 'edit')) return
    let content: Block[] | undefined
    for (const target of targets(event)) {
      const path = resolve(cwd, target)
      const text = await remind(files, sep === '/' ? path : path.replaceAll(sep, '/'), sessionManager?.getSessionId())
      if (!text) continue
      content ??= event.content.slice()
      content.push({ type: 'text', text })
    }
    if (content) return { content, structuredContent: event.structuredContent }
  })
}
