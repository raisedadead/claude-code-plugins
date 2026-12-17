import { describe, expect, test } from 'claude-code/testing'
import { skillLintCases } from './skill-lint.contract.ts'

const tools = { write: 'Write', edit: 'Edit', read: 'Read' }

function entry(name: string) {
  return { name, kind: 'dir', size: 0, mtimeMs: 0, isLink: false }
}

describe('skill lint reminder on PostToolUse never blocks', () => {
  for (const { name, entries, priorContext, steps, reads } of skillLintCases) {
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
        } as never)
        expect(result.block).toBeUndefined()
        if (priorContext !== undefined) expect(result.additionalContext?.[0]).toBe(priorContext)
        if (step.finding === null) {
          if (priorContext === undefined) expect(result.additionalContext).toBeUndefined()
          else expect(result.additionalContext).toEqual([priorContext])
        } else {
          const reminder = result.additionalContext?.[priorContext === undefined ? 0 : 1]
          expect(reminder).toContain(step.finding)
          if (step.excludes !== undefined) expect(reminder).not.toContain(step.excludes)
        }
      }
      if (reads) expect(paths).toEqual(reads)
    })
  }
})
