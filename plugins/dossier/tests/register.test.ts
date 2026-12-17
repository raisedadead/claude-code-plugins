import { describe, expect, test } from 'claude-code/testing'
import { sessionCases } from './session.contract.ts'

const ran = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })
const cwd = '/worktrees/feature branch'
type Call = { argv: readonly string[]; cwd?: string }
const ds = import.meta.dir.replace(/\/tests$/, '/cli/ds')
const invocation = (...args: string[]): Call => ({ argv: ['sh', ds, ...args], cwd })

describe('dossier session start', () => {
  for (const { name, event, triage, prior, context } of sessionCases) {
    test(name, async ($, on) => {
      const calls: Call[] = []
      on('process.run', async (_, e) => {
        calls.push({ argv: e.argv, cwd: e.init?.cwd })
        return typeof triage === 'string' ? { deny: 'cannot start ds' } : ran(triage.stdout, triage.exitCode)
      })
      on('classic.SessionStart', async () => (prior ? { additionalContext: prior } : {}))
      const result = await $.classic.SessionStart({ cwd, source: event })
      expect(calls).toEqual(triage === 'skip' ? [] : [invocation('triage', '--start')])
      expect(result.additionalContext).toEqual(context)
    })
  }

  test('a /clear gives the new session the dossier pin of the old one, before the triage', async ($, on) => {
    const calls: Call[] = []
    on('process.run', async (_, e) => (calls.push({ argv: e.argv, cwd: e.init?.cwd }), ran('')))
    on('classic.SessionStart', async () => ({}))
    on('classic.SessionEnd', async () => ({}))
    await $.classic.SessionEnd({ session_id: 's-old', cwd: '/w', reason: 'clear' } as never)
    await $.classic.SessionStart({ session_id: 's-new', cwd, source: 'clear' } as never)
    const triage = invocation('triage', '--start')
    expect(calls).toEqual([invocation('pin', '--from', 's-old', '--session', 's-new'), triage])
    await $.classic.SessionStart({ session_id: 's-next', cwd, source: 'clear' } as never)
    await $.classic.SessionEnd({ session_id: 's-next', cwd, reason: 'logout' } as never)
    await $.classic.SessionStart({ session_id: 's-last', cwd, source: 'startup' } as never)
    expect(calls.slice(2)).toEqual([triage, triage])
  })

  test('a failed pin transfer still delivers triage and never reuses the old session', async ($, on) => {
    const transfers: string[][] = []
    on('process.run', async (_, e) => {
      if (e.argv[2] !== 'pin') return ran('Out of shape:\n- line 4 - bad row')
      transfers.push(e.argv.slice(3))
      return { deny: 'cannot start ds' }
    })
    on('classic.SessionEnd', async () => ({}))
    on('classic.SessionStart', async () => ({}))
    await $.classic.SessionEnd({ session_id: 's-old', cwd: '/w', reason: 'clear' } as never)
    for (const session_id of ['s-new', 's-next']) {
      const result = await $.classic.SessionStart({ session_id, cwd: '/w', source: 'clear' } as never)
      expect(result.additionalContext).toEqual(['ds triage:\nOut of shape:\n- line 4 - bad row'])
    }
    expect(transfers).toEqual([['--from', 's-old', '--session', 's-new']])
  })
})

const TURN = { answer: '', durationMs: 0, isAborted: false, turnId: 't1', reason: 'answer' } as const

describe('no dossier status line', () => {
  test('a session start, a turn end and a clear set no status line and run no ds status', async ($, on) => {
    const lines: (string | undefined)[] = []
    const argvs: (readonly string[])[] = []
    on('session.surfaces', async () => ({ value: ['terminal'] as const }))
    on('session.id', async () => ({ value: 's1' }))
    on('session.cwd', async () => ({ value: '/s' }))
    on('process.run', async (_, e) => {
      argvs.push(e.argv)
      return ran('demo · plan · 1/3 · next O2 · [H] 1\n')
    })
    on('ui.status', async (_, e) => {
      lines.push(e.text)
      return { value: undefined }
    })
    on('session.start', async (_, e) => ({ cwd: e.cwd }))
    on('turn.complete', async () => ({ text: 'the answer' }))
    on('classic.SessionStart', async () => ({}))
    await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
    await $.turn.complete(TURN)
    await $.classic.SessionStart({ cwd: '/w', source: 'clear' })
    expect(lines).toEqual([])
    expect(argvs.map((argv) => argv.slice(-2))).toEqual([['triage', '--start']])
  })
})
