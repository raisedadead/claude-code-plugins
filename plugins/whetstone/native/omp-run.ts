import { ompName } from './omp-roles.ts'
import { verify } from './research.ts'

type Spawn = (mission: string, options: { agent: string }) => Promise<{ wait(): Promise<string> }>

// The JS eval kernel owns agent() and its wait barrier, not the extension API.
export async function verifyClaims(agent: Spawn, input: unknown, log: (text: string) => void = console.log) {
  // The generated module lives next to the installed adapter, not in the eval kernel's cwd.
  const workflow = await import(new URL('../workflows/verify-claims.js', import.meta.url).href)
  return verify(
    workflow.default,
    input,
    async (id, mission) => {
      const child = await agent(`Whetstone evidence: none\n${mission}`, { agent: ompName(id) })
      return child.wait()
    },
    log,
  )
}
