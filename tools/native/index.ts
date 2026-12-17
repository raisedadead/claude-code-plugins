import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type Handler = (args: string, context: { isIdle(): boolean }) => Promise<void>

export type Host = {
  registerCommand(name: string, command: { description: string; handler: Handler }): void
  sendUserMessage(message: string, options?: { deliverAs: 'followUp' }): void
}

export function commands() {
  const skills = fileURLToPath(new URL('./skills/', import.meta.url))
  const entries = new Map<string, (args: string) => string>()
  for (const entry of readdirSync(skills, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const directory = join(skills, entry.name)
    const name = entry.name.replace('-', ':')
    entries.set(name, (args) => {
      const text = readFileSync(join(directory, 'SKILL.md'), 'utf8')
      const body = text.replace(/^---\n[\s\S]*?\n---\n/, '').trim()
      const request = args ? `\n\nUser arguments:\n${args}` : ''
      return `The user invoked /${name}. Skill directory: ${directory}\n\n${body}${request}`
    })
  }
  return entries
}

export default function register(host: Host): void {
  for (const [name, expand] of commands()) {
    host.registerCommand(name, {
      description: `Run the ${name.replace(':', '-')} skill`,
      async handler(args, context) {
        host.sendUserMessage(expand(args), context.isIdle() ? undefined : { deliverAs: 'followUp' })
      },
    })
  }
}
