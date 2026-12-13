import { describe, expect, test } from 'claude-code/testing'

const ran = (stdout: string, exitCode = 0) => ({ value: { exitCode, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } })

describe('dossier session start', () => {
  test('a start with hanging rows gets the triage as context', async ($, on) => {
    let argv: unknown
    on('process.run', async (...call: unknown[]) => {
      argv = (call[1] as { argv: string[] }).argv
      return ran('Deferred and now due:\n- O2 Approve the PR (OPEN-WORK.md; date 2026-11-01 passed)\n')
    })
    on('classic.SessionStart', async () => ({}))
    const result = await $.classic.SessionStart({ cwd: '/w', source: 'startup' })
    expect((argv as string[]).slice(-2)).toEqual(['triage', '--start'])
    expect(result.additionalContext).toEqual(['ds triage:\nDeferred and now due:\n- O2 Approve the PR (OPEN-WORK.md; date 2026-11-01 passed)'])
  })

  test('a clear runs triage too', async ($, on) => {
    on('process.run', async () => ran('Plan changed since its check:\n- demo'))
    on('classic.SessionStart', async () => ({}))
    expect((await $.classic.SessionStart({ cwd: '/w', source: 'clear' })).additionalContext).toEqual(['ds triage:\nPlan changed since its check:\n- demo'])
  })

  test('a compaction adds nothing and runs nothing', async ($, on) => {
    let calls = 0
    on('process.run', async () => {
      calls += 1
      return ran('Plan changed since its check:\n- demo')
    })
    on('classic.SessionStart', async () => ({}))
    expect((await $.classic.SessionStart({ cwd: '/w', source: 'compact' })).additionalContext).toBeUndefined()
    expect(calls).toBe(0)
  })

  test('a quiet triage, a failed run or a non-repo adds nothing', async ($, on) => {
    const outputs = [ran('Nothing is hanging and no dossier is live.\n'), ran('', 1)]
    on('process.run', async () => outputs.shift() ?? ran(''))
    on('classic.SessionStart', async () => ({}))
    for (let i = 0; i < 3; i += 1) expect((await $.classic.SessionStart({ cwd: '/w', source: 'startup' })).additionalContext).toBeUndefined()
  })

  test('a /clear gives the new session the dossier pin of the old one, before the triage', async ($, on) => {
    const argvs: string[][] = []
    on('process.run', async (_, e) => (argvs.push([...e.argv]), ran('')))
    on('classic.SessionStart', async () => ({}))
    on('classic.SessionEnd', async () => ({}))
    await $.classic.SessionEnd({ session_id: 's-old', cwd: '/w', reason: 'clear' } as never)
    await $.classic.SessionStart({ session_id: 's-new', cwd: '/w', source: 'clear' } as never)
    expect(argvs.map((argv) => argv.slice(2))).toEqual([
      ['pin', '--from', 's-old', '--session', 's-new'],
      ['triage', '--start'],
    ])
    await $.classic.SessionStart({ session_id: 's-next', cwd: '/w', source: 'clear' } as never)
    await $.classic.SessionEnd({ session_id: 's-next', cwd: '/w', reason: 'logout' } as never)
    await $.classic.SessionStart({ session_id: 's-last', cwd: '/w', source: 'startup' } as never)
    expect(argvs.slice(2).map((argv) => argv[2])).toEqual(['triage', 'triage'])
  })

  test('context from beneath is kept', async ($, on) => {
    on('process.run', async () => ran('Out of shape:\n- line 4 - bad row'))
    on('classic.SessionStart', async () => ({ additionalContext: ['rig'] }))
    expect((await $.classic.SessionStart({ cwd: '/w', source: 'startup' })).additionalContext).toEqual(['rig', 'ds triage:\nOut of shape:\n- line 4 - bad row'])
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
