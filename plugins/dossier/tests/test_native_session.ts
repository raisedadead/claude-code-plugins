import assert from 'node:assert/strict'
import { realpathSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'vitest'
import { pinOf } from '../engine/store.ts'
import omp from '../native/omp.ts'
import pi, { type Clear } from '../native/pi.ts'
import type { Runner, Session } from '../native/triage.ts'
import { ds, repo } from './kit.ts'
import { sessionCases } from './session.contract.ts'

type Listener = (event: { reason?: string }, context: Session & { agent: { kind: 'main' | 'sub' } }) => Promise<unknown> | void
const session = (id: string, kind: 'main' | 'sub' = 'main') => ({ cwd: '/a worktree', sessionManager: { getSessionId: () => id }, agent: { kind } })

function bind(host: 'omp' | 'pi', exec: Runner['exec']) {
  const events = new Map<string, Listener>()
  let clear: Clear | undefined
  const register = host === 'omp' ? omp : pi
  register({
    exec,
    on: (event: string, handler: unknown) => events.set(event, handler as Listener),
    registerCommand: (name, command) => {
      if (name === 'clear') clear = command.handler
    },
  })
  return {
    clear,
    emit: (event: string, reason?: string, context = session('first')) => events.get(event)?.({ reason }, context),
  }
}

for (const host of ['omp', 'pi'] as const) {
  for (const { name, event, triage, context, prior } of sessionCases) {
    test(`${host}: ${name}`, async () => {
      const calls: unknown[] = []
      const { emit } = bind(host, async (command, args, options) => {
        calls.push([command, args, options])
        if (typeof triage === 'string') throw new Error('process unavailable')
        return { code: triage.exitCode ?? 0, stdout: triage.stdout }
      })
      if (event === 'compact') await emit('session_compact')
      else if (host === 'omp' && event === 'clear') await emit('session_clear')
      else if (host === 'omp' && event === 'resume') await emit('session_switch', 'resume')
      else await emit('session_start', event === 'clear' ? 'new' : event)
      const invocation = ['sh', [join(import.meta.dirname, '../cli/ds'), 'triage', '--start'], { cwd: '/a worktree', timeout: 20_000 }]
      assert.deepEqual(calls, triage === 'skip' ? [] : [invocation])
      const content = context?.[prior?.length ?? 0]
      assert.deepEqual(await emit('before_agent_start'), content ? { message: { customType: 'dossier-triage', content, display: false } } : undefined)
      assert.equal(await emit('before_agent_start'), undefined)
    })
  }

  test(`${host}: a switch never delivers another session’s pending reminder`, async () => {
    let calls = 0
    const { emit } = bind(host, async () => ({ code: 0, stdout: `private ${++calls}` }))
    const other = session('other')
    await emit('session_start', 'startup')
    await emit(host === 'pi' ? 'session_start' : 'session_switch', 'fork', other)
    assert.equal(await emit('before_agent_start', undefined, other), undefined)
    if (host === 'omp') await emit('session_start', undefined, session('child', 'sub'))
    else await emit('session_start', 'reload')
    assert.equal(calls, 1)
    await emit('session_start', 'startup')
    assert.equal(await emit('before_agent_start', undefined, other), undefined)
    assert.equal(await emit('before_agent_start'), undefined)
  })
}

test('Pi clear pins only the replacement session, never a cancelled replacement or an unrelated new session', async () => {
  const cwd = repo()
  try {
    process.env.DS_SESSION_ID = 'pi-first'
    const plan = ds(cwd, 'new', 'feature')
    assert.equal(plan.code, 0, plan.err)
    const { clear, emit } = bind('pi', async () => ({ code: 0, stdout: 'Due' }))
    assert.ok(clear)
    const current = session('first')
    await clear('', { ...current, newSession: async () => ({ cancelled: true }) })
    await emit('session_start', 'new', session('unrelated'))
    assert.equal(pinOf('pi-unrelated'), undefined)
    const replace = async (id: string) => {
      await clear('', {
        ...current,
        async newSession({ setup }) {
          await setup(session(id).sessionManager)
          return { cancelled: false }
        },
      })
      await emit('session_start', 'new', session(id))
      assert.deepEqual(await emit('before_agent_start', undefined, session(id)), {
        message: { customType: 'dossier-triage', content: 'ds triage:\nDue', display: false },
      })
    }
    await replace('next')
    assert.equal(pinOf('pi-next'), realpathSync(dirname(plan.out)))
    assert.equal(pinOf('omp-next'), undefined)
    await replace('invalid/id')
    assert.equal(pinOf('pi-first'), pinOf('pi-next'))
  } finally {
    delete process.env.DS_SESSION_ID
    rmSync(dirname(cwd), { recursive: true, force: true })
  }
})
