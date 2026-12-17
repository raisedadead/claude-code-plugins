type SessionCase = {
  name: string
  event: 'startup' | 'resume' | 'clear' | 'compact'
  triage: { stdout: string; exitCode?: number } | 'unavailable' | 'skip'
  prior?: string[]
  context?: string[]
}

const due = 'Deferred and now due:\n- O2 Approve the PR (OPEN-WORK.md; date 2026-11-01 passed)'
const stale = 'Plan changed since its check:\n- demo'
const malformed = 'Out of shape:\n- line 4 - bad row'

export const sessionCases: SessionCase[] = [
  { name: 'a start with hanging rows gets the triage as context', event: 'startup', triage: { stdout: `${due}\n` }, context: [`ds triage:\n${due}`] },
  { name: 'a clear runs triage too', event: 'clear', triage: { stdout: stale }, context: [`ds triage:\n${stale}`] },
  {
    name: 'a resume appends triage after existing context',
    event: 'resume',
    triage: { stdout: malformed },
    prior: ['rig'],
    context: ['rig', `ds triage:\n${malformed}`],
  },
  { name: 'a compaction adds nothing and runs nothing', event: 'compact', triage: 'skip' },
  { name: 'a quiet triage adds nothing', event: 'startup', triage: { stdout: 'Nothing is hanging and no dossier is live.\n' } },
  { name: 'empty triage adds nothing', event: 'startup', triage: { stdout: '  \n' } },
  { name: 'a non-repo adds nothing', event: 'startup', triage: { stdout: '', exitCode: 1 } },
  { name: 'a failed triage discards partial output', event: 'resume', triage: { stdout: due, exitCode: 1 }, prior: ['rig'], context: ['rig'] },
  { name: 'a missing executable leaves other context intact', event: 'startup', triage: 'unavailable', prior: ['rig'], context: ['rig'] },
]
