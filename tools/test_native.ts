import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import type { default as register, Handler, Host } from './native/index.ts'
import type { default as registerPi, Start, Transform } from './native/pi.ts'
import type { Handler as LintHandler } from '../plugins/whetstone/native/lint.ts'
import type { Runner } from '../plugins/dossier/native/triage.ts'

const builder = join(import.meta.dirname, 'package-native.ts')
const args = '--topic "a b" $1 $& β `../../runtime/TURN.md` ds path\n/another-command'

for (const host of ['omp', 'pi']) {
  for (const plugin of ['dossier', 'whetstone']) {
    test(`${host}: ${plugin} works from a renamed directory outside the checkout`, async (t) => {
      const root = realpathSync(mkdtempSync(join(tmpdir(), 'native-')))
      t.after(() => rmSync(root, { recursive: true, force: true }))
      const dir = join(root, `moved package '$(printf wrong) "$& #1`)
      const work = join(root, 'work tree')
      mkdirSync(work)
      const run = (command: string, ...argv: string[]) => execFileSync(command, argv, { cwd: work, encoding: 'utf8' }).trim()
      const built = run(process.execPath, builder, host, plugin, join(root, 'original'))
      renameSync(built, dir)
      // Resolve the host's declared entry points after moving the package.
      const entries: string[] = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))[host].extensions
      // Pi supplies agent-core to the specialist entry point only inside its extension loader.
      const loadEntry = (entry: string) => import(pathToFileURL(join(dir, entry)).href)
      const [extension, lifecycle] = await Promise.all([loadEntry(entries[0]), loadEntry(entries[1])])
      const command = plugin === 'dossier' ? 'dossier:build' : 'whetstone:grill'
      const messages: { text: string; delivery?: string }[] = []
      const handlers = new Map<string, Handler>()
      const api: Host = {
        registerCommand: (name, entry) => handlers.set(name, entry.handler),
        sendUserMessage: (text, options) => messages.push({ text, delivery: options?.deliverAs }),
      }
      function startPi(mode: string) {
        let start!: Start
        let input: Transform | undefined
        const load: typeof registerPi = extension.default
        load({
          ...api,
          on(event: string, handler: Start | Transform) {
            if (event === 'session_start') start = handler as Start
            else input = handler as Transform
            return () => {
              input = undefined
            }
          },
        })
        start({}, { mode })
        return input
      }
      if (host === 'pi') startPi('rpc')
      else {
        const load: typeof register = extension.default
        load(api)
      }
      const names = readdirSync(join(import.meta.dirname, '..', 'plugins', plugin, 'skills')).map((name) => `${plugin}:${name}`)
      assert.deepEqual([...handlers.keys()].sort(), names.sort())
      const invoke = handlers.get(command)
      assert.ok(invoke)
      await invoke(args, { isIdle: () => false })
      await invoke('', { isIdle: () => true })
      const skill = join(dir, 'skills', command.replace(':', '-'))
      assert.ok(messages[0].text.includes(skill))
      assert.ok(messages[0].text.endsWith(args))
      assert.equal(messages[0].delivery, 'followUp')
      assert.equal(messages[1].delivery, undefined)
      assert.ok(!messages[1].text.includes(args))
      const prompt = async (name: string) => {
        const handler = handlers.get(name)
        assert.ok(handler)
        await handler('', { isIdle: () => true })
        return messages.at(-1)!.text
      }
      const bin = join(dir, 'runtime/bin')
      const executable = (text: string) => {
        const token = text.match(/'[^`\n]+?\/runtime\/bin\/[\w-]+'/)
        assert.ok(token)
        return run('sh', '-c', `printf %s ${token[0]}`)
      }
      const bundled = plugin === 'dossier' ? 'ds' : 'lint-skill'
      const folder = plugin === 'dossier' ? skill : join(dir, 'skills/whetstone-skill-smith')
      const body = plugin === 'dossier' ? messages[1].text : await prompt('whetstone:skill-smith')
      assert.equal(executable(body), join(bin, bundled))
      assert.equal(resolve(folder, executable(readFileSync(join(folder, 'SKILL.md'), 'utf8'))), join(bin, bundled))
      const research = plugin === 'whetstone' && host === 'omp' ? await prompt('whetstone:research-report') : ''
      if (host === 'pi') {
        for (const mode of ['print', 'json']) {
          handlers.clear()
          const transform = startPi(mode)
          assert.ok(transform)
          const text = `/${command} ${args}`
          assert.deepEqual(transform({ source: 'interactive', text }), { action: 'transform', text: messages[0].text })
          assert.equal(transform({ source: 'interactive', text: `/${command}` })?.text, messages[1].text)
          assert.equal(transform({ source: 'interactive', text: `/${command}-other` }), undefined)
          assert.equal(transform({ source: 'extension', text }), undefined)
          assert.equal(handlers.has(command), false, 'registered commands consume the input before transformation')
        }
      }
      if (plugin === 'dossier') {
        const turn = body.match(/`([^`\n]+\/TURN\.md)`/)
        assert.ok(turn)
        assert.equal(turn[1], realpathSync(join(dir, 'runtime/TURN.md')))
        run('git', 'init', '-q', '-b', 'main')
        const env = {
          ...process.env,
          DS_ROOT: work,
          DS_DOSSIER: '',
          DS_STATE_DIR: join(root, 'state'),
          PI_SESSION_ID: 'same',
          CLAUDE_CODE_SESSION_ID: 'parent',
        }
        const ds = (...argv: string[]) => execFileSync(join(bin, 'ds'), argv, { cwd: work, env, encoding: 'utf8' }).trim()
        const plan = ds('new', 'feature')
        assert.equal(readFileSync(join(plan, '..', '.sessions'), 'utf8').trim(), `${host}-same`)
        assert.equal(ds('path'), join(plan, '..'))
        ds('add', 'Native task', '--register', '--state', 'later', '--tail', 'until 2001-01-01')
        let start!: (event: { reason: string }, context: typeof session) => Promise<void>
        let before!: Parameters<Runner['on']>[1]
        const session = { cwd: work, sessionManager: { getSessionId: () => 'same' }, agent: { kind: 'main' } }
        lifecycle.default({
          exec: async (cmd: string, argv: string[], { cwd }: { cwd: string }) => ({ code: 0, stdout: execFileSync(cmd, argv, { cwd, env, encoding: 'utf8' }) }),
          on(event: string, handler: unknown) {
            if (event === 'session_start') start = handler as typeof start
            if (event === 'before_agent_start') before = handler as typeof before
          },
          registerCommand: api.registerCommand,
        })
        await start({ reason: 'startup' }, session)
        assert.match((await before({}, session))?.message.content ?? '', /Native task/)
      } else {
        const file = join(work, 'skills/tidy/SKILL.md')
        mkdirSync(join(work, 'skills/tidy'), { recursive: true })
        writeFileSync(file, '---\nname: tidy\ndescription: Tidies files.\n---\n')
        const lint = spawnSync(join(bin, 'lint-skill'), [file], { cwd: work, encoding: 'utf8' })
        assert.equal(lint.status, 1, lint.stderr)
        assert.match(lint.stdout, /FAIL tidy: description has no/)
        let handle!: LintHandler
        lifecycle.default({ on: (_event: string, handler: LintHandler) => (handle = handler) })
        const result = await handle({ toolName: 'write', input: { path: file }, details: { resolvedPath: file }, isError: false, content: [] }, { cwd: work })
        assert.match(result?.content.at(-1)?.text ?? '', /FAIL tidy: description has no/)
        assert.match(run(join(bin, 'claim-check'), file), /CLAIMS: CLEAN/)
        const reference = join(dir, 'skills/whetstone-research-report/reference')
        const core = readFileSync(join(reference, 'report-core.md'), 'utf8')
        const siblings = Array.from(core.matchAll(/\]\((\.\.\/\.\.\/[^)#]+\/SKILL\.md)/g), ([, link]) => realpathSync(join(reference, link)))
        assert.deepEqual(new Set(siblings), new Set([join(dir, 'skills/whetstone-html-report/SKILL.md')]))
        const { verify } = await loadEntry('runtime/native/research.ts')
        const input = { claims: [{ claim: 'A', source: 'facts.txt:1' }] }
        const asked: string[] = []
        const refused = async (role: string) => {
          asked.push(role)
          throw new Error('No provider')
        }
        const verifyOmp = async () => {
          const specifier = research.match(/import\(("[^"]+")\)/)
          assert.ok(specifier)
          const { verifyClaims } = await import(JSON.parse(specifier[1]))
          return verifyClaims((_mission: string, { agent }: { agent: string }) => refused(agent), input, t.diagnostic.bind(t))
        }
        const report =
          host === 'pi'
            ? await verify((await loadEntry('runtime/workflows/verify-claims.js')).default, input, refused, t.diagnostic.bind(t))
            : await verifyOmp()
        assert.deepEqual(asked, [host === 'pi' ? 'whetstone:whetstone-grounder' : 'whetstone-grounder'])
        assert.deepEqual(report.tally, { UNRULED: 1 })
      }
    })
  }
}
