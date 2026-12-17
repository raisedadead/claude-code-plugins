import { bindTriage, type Runner, type Session } from './triage.ts'

type Context = Session & { agent: { kind: 'main' | 'sub' } }
type Omp = Runner & {
  on(
    event: 'session_start' | 'session_clear' | 'session_switch',
    handler: (event: { reason?: 'resume' | 'new' | 'fork' }, context: Context) => Promise<void> | void,
  ): void
}

export default function dossier(omp: Omp): void {
  const triage = bindTriage(omp)
  const start = (event: { reason?: string }, context: Context) => {
    if (context.agent.kind === 'main') return triage(event.reason === 'fork' ? undefined : context)
  }
  omp.on('session_start', start)
  omp.on('session_clear', start)
  omp.on('session_switch', start)
}
