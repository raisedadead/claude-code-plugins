import { readdir, readFile } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { skillLintReminder } from '../hooks/skill-lint.ts'

type Block = { type: string; text?: string }
type Result = { content: Block[]; structuredContent?: unknown }
type Event = Result & { toolName: string; input: Record<string, unknown>; isError: boolean; details?: unknown }
export type Handler = (event: Event, context: { cwd: string }) => Promise<Result | undefined>
export type Host = { on(name: 'tool_result', handler: Handler): void }

const files = {
  read: (path: string) => readFile(path, 'utf8'),
  list: (folder: string) => readdir(folder, { withFileTypes: true }),
}

export function registerLint(host: Host, targets: (event: Event) => Iterable<string>): void {
  host.on('tool_result', async (event, { cwd }) => {
    if (event.isError || (event.toolName !== 'write' && event.toolName !== 'edit')) return
    let content: Block[] | undefined
    for (const target of targets(event)) {
      const path = resolve(cwd, target)
      const text = await skillLintReminder(files, sep === '/' ? path : path.replaceAll(sep, '/'))
      if (!text) continue
      content ??= event.content.slice()
      content.push({ type: 'text', text })
    }
    if (content) return { content, structuredContent: event.structuredContent }
  })
}
