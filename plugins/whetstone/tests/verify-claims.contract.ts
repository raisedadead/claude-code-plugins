import assert from 'node:assert/strict'
import { test } from 'vitest'

type Claim = { claim: string; source: string; date?: string; primary?: boolean }
export type Result = {
  question?: string
  claims?: (Claim & { verdict: string; quote: string; why: string })[]
  tally?: Record<string, number>
  gaps?: string[]
  error?: string
}
type Run = (
  args: { claims?: Claim[]; question?: string; batch?: number },
  ground: (ids: number[]) => Promise<unknown>,
  scout?: () => Promise<unknown>,
) => Promise<Result>

function claims(n: number): Claim[] {
  return Array.from({ length: n }, (_, i) => ({ claim: `claim ${i + 1}`, source: `https://example.com/${i + 1}` }))
}

function confirmed(id: number) {
  return { id, verdict: 'CONFIRMED', quote: 'q', why: 'says so' }
}

export function verifyClaimsContract(run: Run): void {
  test('sends the claims to grounders in batches and rules on every claim', async () => {
    const sizes: number[] = []
    const result = await run({ claims: claims(12) }, async (ids) => {
      sizes.push(ids.length)
      return { verdicts: ids.map(confirmed) }
    })
    assert.deepEqual(sizes, [5, 5, 2])
    assert.deepEqual(result.tally, { CONFIRMED: 12 })
  })

  test('marks a claim the grounder skipped, or a failed batch, as unruled', async () => {
    let batch = 0
    const result = await run({ claims: claims(7), batch: 3 }, async (ids) => {
      batch += 1
      if (batch === 2) throw new Error('agent died')
      return { verdicts: ids.filter((id) => id !== 2).map(confirmed) }
    })
    assert.equal(result.claims?.length, 7)
    assert.deepEqual(result.tally, { CONFIRMED: 3, UNRULED: 4 })
  })

  test('refuses to run with neither a question nor claims', async () => {
    let started = false
    const fail = async () => {
      started = true
      assert.fail('no agent may start')
    }
    const result = await run({}, fail, fail)
    assert.equal(started, false)
    assert.match(result.error ?? '', /args.question or args.claims/)
  })

  test('treats a verdict with no quote, or a grounder that returns nothing, as no ruling', async () => {
    let batch = 0
    const result = await run({ claims: claims(4), batch: 2 }, async (ids) => {
      batch += 1
      if (batch === 2) return null
      return { verdicts: ids.map((id) => ({ ...confirmed(id), quote: id === 1 ? ' ' : 'q' })) }
    })
    assert.deepEqual(result.tally, { CONFIRMED: 1, UNRULED: 3 })
  })

  test('deduplicates gathered claims, keeping the first source and gaps from both stages', async () => {
    const question = 'What changed?'
    const first = { claim: 'First change', source: 'https://example.com/a', date: '2026-01-01', primary: true }
    const second = { claim: 'Next change', source: 'https://example.com/b', date: '', primary: false }
    const reports = [{ claims: [first], gaps: ['missing dates'] }, { claims: [{ ...second, claim: ' FIRST   change ' }, second] }]
    const result = await run(
      { question },
      async (ids) => ({ verdicts: ids.map(confirmed), gaps: ['missing archive'] }),
      async () => reports.shift(),
    )
    assert.equal(result.question, question)
    assert.deepEqual(
      result.claims?.map(({ claim, source, date, primary }) => ({ claim, source, date, primary })),
      [first, second],
    )
    assert.deepEqual(result.tally, { CONFIRMED: 2 })
    assert.deepEqual(result.gaps, ['missing dates', 'missing archive'])
  })

  test('retains scout gaps when there is nothing to verify', async () => {
    const gaps = ['missing docs', 'missing changelog']
    let grounded = false
    const result = await run(
      { question: 'What changed?' },
      async () => {
        grounded = true
      },
      async () => ({ claims: [], gaps: gaps.splice(0, 1) }),
    )
    assert.equal(grounded, false)
    assert.match(result.error ?? '', /no claims/)
    assert.deepEqual(result.claims, [])
    assert.deepEqual(result.tally, {})
    assert.deepEqual(result.gaps, ['missing docs', 'missing changelog'])
  })

  test('matches out-of-order verdicts by batch-local id and keeps input order', async () => {
    let batch = 0
    const result = await run({ claims: claims(4), batch: 2 }, async () => {
      batch += 1
      return { verdicts: [2, 1].map((id) => ({ ...confirmed(id), quote: `${batch}:${id}` })) }
    })
    const evidence = result.claims?.map(({ claim, quote }) => [claim, quote])
    assert.deepEqual(evidence, [
      ['claim 1', '1:1'],
      ['claim 2', '1:2'],
      ['claim 3', '2:1'],
      ['claim 4', '2:2'],
    ])
  })
}
