import assert from 'node:assert/strict'
import { test } from 'vitest'
import { verify as run } from '../native/research.ts'
import { nativeWorkflow } from './native_workflow.ts'
import { verifyClaimsContract } from './verify-claims.contract.ts'

const verify = run.bind(null, await nativeWorkflow())

const gathererRole = 'whetstone:gatherer'
const grounderRole = 'whetstone:whetstone-grounder'
const claim = { claim: 'The default changed', source: 'defaults.ts:10', date: '', primary: true }
const verdict = { id: 1, verdict: 'CONFIRMED', quote: 'new default', why: 'explicitly set' }

verifyClaimsContract(async (args, ground, scout) => {
  const unexpected: string[] = []
  const result = await verify(
    args,
    async (role, mission) => {
      if (role === gathererRole && scout) return JSON.stringify(await scout())
      if (role === grounderRole) return JSON.stringify(await ground([...mission.matchAll(/^(\d+)\. CLAIM:/gm)].map((match) => Number(match[1]))))
      unexpected.push(role)
      return 'null'
    },
    () => undefined,
  )
  assert.deepEqual(unexpected, [])
  return result
})

test('a missing scout and malformed rows do not discard another scout’s evidence or either stage’s valid gaps', async () => {
  const logs: string[] = []
  const missions: string[] = []
  const result = await verify(
    'Which default changed?',
    async (role, mission) => {
      missions.push(mission)
      if (missions.length === 1) return ''
      if (role === gathererRole) {
        const claims = [null, { ...claim, primary: 'yes' }, { claim: 'missing date', source: 'a', primary: true }, claim]
        return JSON.stringify({ claims, gaps: ['old version', 1] })
      }
      return JSON.stringify({ verdicts: [verdict], gaps: [null, 'history'] })
    },
    (message) => logs.push(message),
  )
  assert.deepEqual(
    result.claims?.map((row) => [row.claim, row.source, row.verdict]),
    [[claim.claim, claim.source, 'CONFIRMED']],
  )
  assert.deepEqual(result.gaps, ['old version', 'history'])
  assert.ok(logs.some((line) => line.includes('1 of 2 gatherers returned nothing')))
  assert.ok(missions[2].includes(`1. CLAIM: ${claim.claim}\n   SOURCE: ${claim.source} (primary)`))
  for (const [i, mission] of missions.entries()) {
    assert.ok(mission.includes('QUESTION: Which default changed?'))
    const schema = JSON.parse(mission.slice(mission.lastIndexOf('\n') + 1))
    assert.deepEqual(schema.required, [i < 2 ? 'claims' : 'verdicts'])
  }
})

test('a single fenced JSON reply is accepted, not a fragment embedded in prose or a second reply', async () => {
  const json = JSON.stringify({ verdicts: [verdict] })
  const block = '```json\r\n' + json + '\r\n```'
  const replies = [block, `\`\`\`\n${json}\n\`\`\``, `Example:\n${block}`, `${block}\n${block}`]
  const result = await verify(
    { claims: replies.map((_, i) => ({ ...claim, claim: `entry ${i}` })), batch: 1 },
    async () => replies.shift() ?? '',
    () => undefined,
  )
  assert.deepEqual(
    result.claims?.map((row) => row.verdict),
    ['CONFIRMED', 'CONFIRMED', 'UNRULED', 'UNRULED'],
  )
})

test('an unknown id, non-string quote, invented verdict or absent explanation cannot rule a claim', async () => {
  const verdicts = [
    null,
    { ...verdict, id: 99 },
    { ...verdict, id: '1' },
    { ...verdict, id: 2, quote: ['looks like a quote'] },
    { ...verdict, id: 3, quote: 123 },
    { ...verdict, id: 4, verdict: 'APPROVED' },
    { ...verdict, id: 5, why: undefined },
    { ...verdict, id: 6, verdict: 'SOURCE-DEAD' },
  ]
  const result = await verify(
    { claims: Array(6).fill(claim), batch: 6 },
    async () => JSON.stringify({ verdicts, gaps: ['inaccessible'] }),
    () => undefined,
  )
  assert.deepEqual(result.tally, { UNRULED: 5, 'SOURCE-DEAD': 1 })
  assert.deepEqual(
    result.claims?.map((row) => row.quote),
    ['', '', '', '', '', verdict.quote],
  )
  assert.deepEqual(result.gaps, ['inaccessible'])
})

test('failed, absent and malformed children leave ordered rows and do not exhaust the four dispatch slots', async () => {
  const claims = Array.from({ length: 9 }, (_, i) => ({ ...claim, claim: `change ${i}` }))
  const logs: string[] = []
  let active = 0
  let peak = 0
  let calls = 0
  const result = await verify(
    { claims, batch: 1 },
    async () => {
      const i = calls++
      peak = Math.max(peak, ++active)
      await Promise.resolve()
      active--
      if (i === 0) throw new Error('child failed')
      return ['null', '', '{"verdicts":false,"gaps":["no access"]}', 'not JSON'][i - 1] ?? JSON.stringify({ verdicts: [verdict] })
    },
    (message) => logs.push(message),
  )
  assert.equal(peak, 4)
  assert.deepEqual(
    result.claims?.map((row) => row.claim),
    claims.map((row) => row.claim),
  )
  assert.deepEqual(result.tally, { UNRULED: 5, CONFIRMED: 4 })
  assert.deepEqual(result.gaps, ['no access'])
  assert.ok(logs.some((line) => line.includes('child failed')))
})

test('missing web access invalidates only URL rulings, even when a grounder claims it has a quote', async () => {
  const claims = [claim, { ...claim, source: 'https://example.org' }, { ...claim, source: 'http://example.com' }]
  const verdicts = [verdict, { ...verdict, id: 2 }, { ...verdict, id: 3, verdict: 'SOURCE-DEAD' }]
  const result = await verify(
    { claims },
    async () => JSON.stringify({ verdicts }),
    () => undefined,
    undefined,
    false,
  )
  assert.deepEqual(result.tally, { CONFIRMED: 1, UNRULED: 2 })
  assert.deepEqual(
    result.claims?.map((row) => row.quote),
    [verdict.quote, '', ''],
  )
  assert.match(result.claims?.[1].why ?? '', /web_fetch/)
})

test('invalid arguments never launch scouts or grounders', async () => {
  let launched = false
  for (const input of [
    null,
    { question: ' ' },
    { question: 1 },
    '{"question":',
    { question: 'valid', claims: {} },
    { claims: [claim, null] },
    { claims: [{ ...claim, source: '' }] },
    { claims: [{ ...claim, date: 1 }] },
    { claims: [{ ...claim, primary: 1 }] },
    { claims: [claim], batch: 0.5 },
    JSON.stringify({ question: 'valid', scouts: 'two' }),
  ]) {
    const result = await verify(
      input,
      async () => {
        launched = true
        return 'null'
      },
      () => undefined,
    )
    assert.ok(result.error)
  }
  assert.equal(launched, false)
})

test('cancellation rejects with the original reason instead of starting queued work or reporting unruled claims', async () => {
  const controller = new AbortController()
  const reason = new Error('cancelled')
  let calls = 0
  const dispatch = async () => {
    calls++
    controller.abort(reason)
    throw reason
  }
  const args = { claims: Array(8).fill(claim), batch: 1 }
  await assert.rejects(
    verify(args, dispatch, () => undefined, controller.signal),
    (error) => error === reason,
  )
  await assert.rejects(
    verify(args, dispatch, () => undefined, controller.signal),
    (error) => error === reason,
  )
  assert.equal(calls, 1)
})
