import type { Register } from 'claude-code'
import { startSession } from '../engine/session.ts'

let cleared: string | undefined

export const register: Register = (on) => {
  on('classic.SessionEnd', async ($, e, next) => {
    cleared = e.reason === 'clear' ? e.session_id : undefined
    return next(e)
  })
  on('classic.SessionStart', async ($, e, next) => {
    const result = await next(e)
    if (e.source === 'compact') return result
    const from = cleared
    cleared = undefined
    const transfer = from && e.source === 'clear' && e.session_id ? { from, to: e.session_id } : undefined
    const reminder = await startSession($.plugin.root, e.cwd, (argv, options) => $.process.run(argv, options), transfer)
    if (!reminder) return result
    return { ...result, additionalContext: [...(result.additionalContext ?? []), reminder] }
  })
}
