import type { Register } from 'claude-code'
import { skillLintReminder } from './skill-lint.ts'

export const register: Register = (on) => {
  on('classic.PostToolUse', async ($, e, next) => {
    const result = await next(e)
    if (e.tool_name !== 'Edit' && e.tool_name !== 'Write') return result
    const input = (e.tool_input ?? {}) as Record<string, unknown>
    const path = typeof input.file_path === 'string' ? input.file_path : ''
    const context = await skillLintReminder({ read: (file) => $.fs.read(file), list: (folder) => $.fs.list(folder) }, path)
    if (!context) return result
    return { ...result, additionalContext: [...(result.additionalContext ?? []), context] }
  })
}
