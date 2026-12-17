import register, { commands, type Host } from './index.ts'

type Input = { text: string; source: string }
export type Transform = (event: Input) => { action: 'transform'; text: string } | undefined
export type Start = (event: unknown, context: { mode: string }) => void

type Pi = Host & {
  on(event: 'session_start', handler: Start): () => void
  on(event: 'input', handler: Transform): () => void
}

export default function registerPi(pi: Pi): void {
  // Pi's print loop awaits the original prompt, not sendUserMessage's separate run.
  const off = pi.on('session_start', (_, { mode }) => {
    off()
    if (mode !== 'print' && mode !== 'json') return register(pi)
    const entries = commands()
    pi.on('input', ({ text, source }) => {
      if (source === 'extension' || !text.startsWith('/')) return
      const end = text.indexOf(' ')
      const expand = entries.get(text.slice(1, end < 0 ? undefined : end))
      if (expand) return { action: 'transform', text: expand(end < 0 ? '' : text.slice(end + 1)) }
    })
  })
}
