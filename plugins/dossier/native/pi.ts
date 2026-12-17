import { carryPin } from '../engine/store.ts'
import { bindTriage, type Runner, type Session } from './triage.ts'

type CommandContext = Session & {
  newSession(options: { setup(manager: Session['sessionManager']): Promise<void> }): Promise<{ cancelled: boolean }>
}
export type Clear = (args: string, context: CommandContext) => Promise<void>
type Pi = Runner & {
  on(event: 'session_start', handler: (event: { reason: 'startup' | 'new' | 'resume' | 'fork' | 'reload' }, context: Session) => Promise<void> | void): void
  registerCommand(name: string, command: { description: string; handler: Clear }): void
}

export default function dossier(pi: Pi): void {
  const triage = bindTriage(pi)
  pi.on('session_start', ({ reason }, context) => triage(reason === 'reload' || reason === 'fork' ? undefined : context))
  pi.registerCommand('clear', {
    description: 'Start a new Pi session with the current dossier pin',
    async handler(_, context) {
      const from = context.sessionManager.getSessionId()
      await context.newSession({
        async setup(manager) {
          const to = manager.getSessionId()
          if (!from || !to) return
          try {
            carryPin(`pi-${from}`, `pi-${to}`)
          } catch {
            // A pin failure must not interrupt Pi between session replacement and rebinding.
          }
        },
      })
    },
  })
}
