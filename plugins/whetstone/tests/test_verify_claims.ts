import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { type Result, verifyClaimsContract } from './verify-claims.contract.ts'

const SCRIPT = readFileSync(join(import.meta.dirname, '..', 'workflows', 'verify-claims.js'), 'utf8').replace('export const meta', 'const meta')
const AsyncFunction = Object.getPrototypeOf(async () => undefined).constructor as new (...names: string[]) => (...values: unknown[]) => Promise<Result>
const workflow = new AsyncFunction('args', 'agent', 'parallel', 'log', 'phase', SCRIPT)

verifyClaimsContract(async (args, ground, scout) => {
  const unexpected: (string | undefined)[] = []
  function agent(prompt: string, { agentType }: { agentType?: string }): Promise<unknown> {
    if (agentType === 'whetstone:whetstone-scout' && scout) return scout()
    if (agentType === 'whetstone:whetstone-grounder') {
      return ground([...prompt.matchAll(/^(\d+)\. CLAIM:/gm)].map((match) => Number(match[1])))
    }
    unexpected.push(agentType)
    return Promise.resolve(null)
  }
  const parallel = (thunks: (() => Promise<unknown>)[]): Promise<unknown[]> => Promise.all(thunks.map((thunk) => thunk().catch(() => null)))
  const result = await workflow(
    args,
    agent,
    parallel,
    () => undefined,
    () => undefined,
  )
  assert.deepEqual(unexpected, [])
  return result
})
