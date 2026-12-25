import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, test } from 'vitest'
import type { Handler, Host } from '../native/lint.ts'
import omp from '../native/omp.ts'
import pi from '../native/pi.ts'
import { guidePointer, skillLintCases } from './skill-lint.contract.ts'

const root = mkdtempSync(join(tmpdir(), 'native lint-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))

function put(path: string, text = 'no frontmatter') {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  return path
}

function load(register: (host: Host) => void) {
  let result!: Handler
  register({ on: (_, handler) => (result = handler) })
  return result
}

const content = [
  { type: 'text', text: 'earlier tool output' },
  { type: 'image', data: 'AQ==', mimeType: 'image/png' },
]

for (const [host, handle] of Object.entries({ omp: load(omp), pi: load(pi) })) {
  for (const { name, entries, priorContext, steps } of skillLintCases) {
    test(`${host}: ${name}`, async () => {
      const cwd = mkdtempSync(join(root, 'work-'))
      const skills = join(cwd, 'skills')
      const before = priorContext ? [...content, { type: 'text', text: priorContext }] : content
      const structuredContent = host === 'pi' ? { previous: true } : undefined

      for (const { files, operation, path, finding, excludes, pointer, session = 'first' } of steps) {
        const target = relative('/w', path)
        const absolute = join(cwd, target)
        for (const [file, text] of Object.entries(files)) put(join(cwd, relative('/w', file)), text)
        if (!(path in files)) rmSync(absolute, { force: true })
        if (entries === 'EACCES') chmodSync(skills, 0o111)
        else if (entries.includes('README.md')) put(join(skills, 'README.md'))
        const input = host === 'omp' && operation === 'edit' ? { input: `@@:open ${target}\n@@:find\nold\n@@:rep\nnew` } : { path: target }
        const details = host === 'pi' ? undefined : operation === 'write' ? { resolvedPath: absolute } : { path: absolute, op: 'update' }
        const event = { toolName: operation, input, content: before, structuredContent, isError: false, details }
        let result
        try {
          result = await handle(event, { cwd, sessionManager: { getSessionId: () => `${name}:${session}` } })
        } finally {
          if (entries === 'EACCES') chmodSync(skills, 0o755)
        }

        if (finding === null && !pointer) {
          assert.equal(result, undefined)
          continue
        }
        assert.ok(result)
        assert.deepEqual(result.content.slice(0, -1), before)
        assert.deepEqual(result.structuredContent, structuredContent)
        assert.ok(!('isError' in result))
        const reminder = result.content.at(-1)?.text

        if (finding === null) assert.ok(!reminder?.includes('skill-smith lint for'), reminder)
        else assert.ok(reminder?.includes(finding), reminder)
        assert.equal(reminder?.includes(guidePointer), pointer ?? false, reminder)
        if (excludes) assert.ok(!reminder?.includes(excludes))
      }
    })
  }

  test(`${host}: failed writes and edits, reads and unrelated files never report existing findings`, async () => {
    const cwd = mkdtempSync(join(root, 'work-'))
    const skill = put(join(cwd, 'skills/tidy/SKILL.md'))
    const notes = put(join(cwd, 'skills/tidy/notes/SKILL.md'))
    for (const toolName of ['edit', 'write', 'read']) {
      for (const path of [skill, notes]) {
        const isError = path === skill && toolName !== 'read'
        const details = toolName === 'write' ? { resolvedPath: path } : { path, op: 'update' }
        assert.equal(await handle({ toolName, input: { path }, content, isError, details }, { cwd }), undefined)
      }
    }
  })
}

for (const [host, register] of Object.entries({ omp, pi })) {
  test(`${host}: a host with no session id shows the guide pointer once per registration`, async () => {
    const cwd = mkdtempSync(join(root, 'work-'))
    const path = put(join(cwd, 'skills/tidy/SKILL.md'), '---\nname: tidy\ndescription: Use when asked.\n---\n')
    const details = host === 'omp' ? { resolvedPath: path } : undefined
    const event = { toolName: 'write', input: { path }, content, isError: false, details }

    for (const handle of [load(register), load(register)]) {
      const first = await handle(event, { cwd })
      assert.ok(first?.content.at(-1)?.text?.includes(guidePointer))
      assert.equal(await handle(event, { cwd }), undefined)
    }
  })
}

test('omp: one reminder per landed patch destination, never a failed section, deletion or no-op', async () => {
  const cwd = mkdtempSync(join(root, 'work-'))
  const skill = (name: string) => put(join(cwd, 'skills', name, 'SKILL.md'))
  const created = skill('created')
  const moved = skill('moved')
  const perFileResults = [
    { path: created, op: 'create' },
    { path: created, op: 'update' },
    { path: moved, sourcePath: skill('source'), move: moved, op: 'update' },
    { path: skill('failed'), isError: true, op: 'update' },
    { path: skill('gone'), op: 'delete' },
    { path: skill('unchanged'), diff: '' },
  ]
  const input = { input: '*** Begin Patch\n*** Add File: skills/created/SKILL.md\n+no frontmatter\n*** End Patch' }
  const event = { toolName: 'edit', input, details: { perFileResults }, isError: false, content }
  const result = await load(omp)(event, { cwd })
  assert.ok(result)
  assert.deepEqual(result.content.slice(0, -2), content)
  assert.match(result.content.at(-2)?.text ?? '', /FAIL created:/)
  assert.match(result.content.at(-1)?.text ?? '', /FAIL moved:/)
  assert.equal(await load(omp)({ ...event, isError: true }, { cwd }), undefined)
})

test('Pi: edits resolve @ paths, Unicode spaces and file URLs to the persisted skill', async () => {
  const cwd = mkdtempSync(join(root, 'work-'))
  const file = put(join(cwd, 'my project/skills/tidy/SKILL.md'))
  for (const path of ['@my\u00a0project/skills/tidy/SKILL.md', pathToFileURL(file).href]) {
    const result = await load(pi)({ toolName: 'edit', input: { path }, content, isError: false }, { cwd })
    assert.match(result?.content.at(-1)?.text ?? '', /FAIL tidy:/)
  }
})
