import { describe, expect, test } from 'claude-code/testing'
import { guidePointer, type LintCase, skillLintCases } from './skill-lint.contract.ts'

const tools = { write: 'Write', edit: 'Edit', read: 'Read' }
const path = '/w/skills/tidy/SKILL.md'
const edit = { operation: 'edit' as const, path, files: { [path]: '---\nname: tidy\ndescription: Use when asked.\n---\n' }, finding: null }

const agentCase: LintCase = {
  name: 'the main thread and each agent of a session get the guide pointer once',
  entries: ['tidy'],
  steps: [{ ...edit, pointer: true }, { ...edit, agent: 'one', pointer: true }, { ...edit, agent: 'one' }, { ...edit, agent: 'two', pointer: true }, edit],
}

function entry(name: string) {
  return { name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false }
}

describe('skill lint reminder on PostToolUse never blocks', () => {
  for (const { name, entries, priorContext, steps, reads } of [...skillLintCases, agentCase]) {
    test(name, async ($, on) => {
      const paths: string[] = []
      let files: Record<string, string>
      on('fs.read', async (_, e) => {
        paths.push(e.path)
        const text = files[e.path]
        if (text === undefined) throw new Error(`ENOENT ${e.path}`)
        return { value: text }
      })
      on('fs.list', async () => {
        if (entries === 'EACCES') throw new Error(entries)
        return { value: entries.map(entry) }
      })
      on('classic.PostToolUse', async () => (priorContext === undefined ? {} : { additionalContext: [priorContext] }))

      for (const [index, step] of steps.entries()) {
        files = step.files
        const result = await $.classic.PostToolUse({
          tool_name: tools[step.operation],
          tool_input: { file_path: step.path },
          tool_response: {},
          tool_use_id: `u${index}`,
          session_id: `${name}:${step.session ?? 'first'}`,
          agent_id: step.agent,
        } as never)
        expect(result.block).toBeUndefined()
        if (priorContext !== undefined) expect(result.additionalContext?.[0]).toBe(priorContext)

        if (step.finding === null && !step.pointer) {
          if (priorContext === undefined) expect(result.additionalContext).toBeUndefined()
          else expect(result.additionalContext).toEqual([priorContext])
        } else {
          const reminder = result.additionalContext?.[priorContext === undefined ? 0 : 1]

          if (step.finding === null) expect(reminder).not.toContain('skill-smith lint for')
          else expect(reminder).toContain(step.finding)

          if (step.pointer) expect(reminder).toContain(guidePointer)
          else expect(reminder).not.toContain(guidePointer)
          if (step.excludes !== undefined) expect(reminder).not.toContain(step.excludes)
        }
      }
      if (reads) expect(paths).toEqual(reads)
    })
  }
})
