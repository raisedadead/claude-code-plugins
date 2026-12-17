import assert from 'node:assert/strict'
import { test } from 'vitest'
import { byCodePoint, pythonInt } from '../hooks/text.ts'

test('column limits and run counts accept signed decimal digits across scripts, not numeric prefixes', () => {
  assert.equal(pythonInt('\u2009+１_٢٣\u00a0'), 123)
  assert.equal(pythonInt('-𝟜𝟘'), -40)
  for (const invalid of ['_1', '2_', '1__2', '1.5', '2px', 'Ⅵ']) assert.equal(pythonInt(invalid), undefined)
})

test('skill paths and report names sort by Unicode scalar, not UTF-16 code unit or locale', () => {
  const names = ['a𐀀', 'a\uE000', 'aa', 'a']
  assert.deepEqual(names.sort(byCodePoint), ['a', 'aa', 'a\uE000', 'a𐀀'])
})
