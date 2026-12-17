import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startSession } from '../engine/session.ts'

export type Session = {
  cwd: string
  sessionManager: { getSessionId(): string }
}

type Reminder = { message: { customType: string; content: string; display: false } }
export type Runner = {
  exec(command: string, args: string[], options: { cwd: string; timeout: number }): Promise<{ code: number; stdout: string }>
  on(event: 'before_agent_start', handler: (event: unknown, context: Session) => Promise<Reminder | undefined>): void
}

const root = dirname(dirname(fileURLToPath(import.meta.url)))

export function bindTriage(host: Runner) {
  let pending: { id: string; result: Promise<string | undefined> } | undefined
  host.on('before_agent_start', async (_, context) => {
    const next = pending
    pending = undefined
    if (!next || next.id !== context.sessionManager.getSessionId()) return undefined
    const content = await next.result
    if (content) return { message: { customType: 'dossier-triage', content, display: false } }
  })
  return async (context?: Session) => {
    if (!context) {
      pending = undefined
      return
    }
    const id = context.sessionManager.getSessionId()
    const result = startSession(root, context.cwd, async ([command, ...args], { cwd, timeoutMs }) => {
      const { code, stdout } = await host.exec(command, args, { cwd, timeout: timeoutMs })
      return { exitCode: code, stdout }
    })
    pending = { id, result }
    await result
  }
}
