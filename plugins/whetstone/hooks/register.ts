import type { Register } from 'claude-code'
import { createSkillReminder } from './skill-lint.ts'

export const register: Register = (on) => {
  const remind = createSkillReminder()
  on('classic.PostToolUse', async ($, e, next) => {
    const result = await next(e)
    if (e.tool_name !== 'Edit' && e.tool_name !== 'Write') return result
    const input = (e.tool_input ?? {}) as Record<string, unknown>
    const path = typeof input.file_path === 'string' ? input.file_path : ''
    const key = e.agent_id ? `${e.session_id}:${e.agent_id}` : e.session_id
    const context = await remind({ read: (file) => $.fs.read(file), list: (folder) => $.fs.list(folder) }, path, key)
    if (!context) return result
    return { ...result, additionalContext: [...(result.additionalContext ?? []), context] }
  })
}
