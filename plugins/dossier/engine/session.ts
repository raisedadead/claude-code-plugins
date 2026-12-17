export function sessionId(env: Record<string, string | undefined>): string {
  return env.DS_SESSION_ID ?? env.CLAUDE_CODE_SESSION_ID ?? ''
}

type Run = (argv: string[], options: { cwd: string; timeoutMs: number }) => Promise<{ exitCode: number; stdout: string }>
type Transfer = { from: string; to: string }

export async function startSession(root: string, cwd: string, run: Run, transfer?: Transfer): Promise<string | undefined> {
  const ds = async (...args: string[]) => {
    try {
      return await run(['sh', `${root}/cli/ds`, ...args], { cwd, timeoutMs: 20_000 })
    } catch {
      return undefined
    }
  }
  if (transfer) await ds('pin', '--from', transfer.from, '--session', transfer.to)
  const done = await ds('triage', '--start')
  if (done?.exitCode !== 0) return undefined
  const text = done.stdout.trim()
  if (!text || text === 'Nothing is hanging and no dossier is live.') return undefined
  return `ds triage:\n${text}`
}
