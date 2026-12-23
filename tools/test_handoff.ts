import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { test } from 'node:test'
import { checkCall, getRole } from '../plugins/whetstone/native/roles.ts'

const title = 'feat: add greeting'
const plan = `# greeting

state: plan
branch: greeting
base: main
pr: ${title}
checked: -
row: O1

## Goal

Greet the reader.

## Scope

- in: greeting.txt
- out: translations

## Decisions

confirmed: "go"

## Checks

| name | command | expect | guard | rows |
|---|---|---|---|---|
| hello | \`grep -x Hello greeting.txt\` | exit 0 | no | O2 |

## Edge cases

- empty file → hello

## Commits

| subject | rows | paths |
|---|---|---|
| ${title} | O2 | greeting.txt |

## Rows

- O2 next A Add greeting

## Notes
`

const read = (file: string) => readFileSync(file, 'utf8').trim()

test('omp, Pi and Claude share a linked worktree but only the rig supplies review authority', (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'handoff-')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const main = join(root, 'main')
  const work = join(root, 'linked tree')
  const state = join(root, 'state')
  const env = {
    HOME: root,
    TMPDIR: root,
    PATH: `${root}:${dirname(process.execPath)}:${process.env.PATH}`,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_ALLOW_PROTOCOL: 'file',
    DS_STATE_DIR: state,
    DS_CI_APPEAR: '0',
    DS_CI_LIMIT: '0',
  }
  const run = (cwd: string, cmd: string, ...args: string[]) => execFileSync(cmd, args, { cwd, env, encoding: 'utf8', timeout: 10000 }).trim()
  const git = (...args: string[]) => run(work, 'git', ...args)
  run(root, 'git', 'init', '-q', '-b', 'main', main)
  run(main, 'git', 'config', 'user.email', 'test@example.invalid')
  run(main, 'git', 'config', 'user.name', 'Test')
  run(main, 'git', 'commit', '-qm', 'initial', '--allow-empty')
  run(main, 'git', 'worktree', 'add', '-qb', 'greeting', work)
  const remote = join(root, 'team', 'example.git')
  run(root, 'git', 'init', '-q', '--bare', remote)
  git('remote', 'add', 'origin', remote)
  git('push', '-q', 'origin', 'main')

  function cli(bin: string, session: NodeJS.ProcessEnv) {
    return (command: string | number, ...rest: string[]) => {
      const status = typeof command === 'number' ? command : 0
      const args = typeof command === 'number' ? rest : [command, ...rest]
      const result = spawnSync(bin, args, { cwd: work, env: { ...env, ...session }, encoding: 'utf8', timeout: 10000 })
      if (result.error) throw result.error
      assert.equal(result.status, status, `${bin} ${args.join(' ')}: ${result.stderr || result.stdout}`)
      return (status ? result.stderr : result.stdout).trim()
    }
  }
  function relocated(host: string) {
    const built = run(work, process.execPath, join(import.meta.dirname, 'package-native.ts'), host, 'dossier', join(root, 'original'))
    const moved = join(root, `${host} package`)
    renameSync(built, moved)
    return cli(join(moved, 'runtime/bin/ds'), { PI_SESSION_ID: 'shared' })
  }
  const omp = relocated('omp')
  const pi = relocated('pi')
  const claude = cli(join(import.meta.dirname, '../plugins/dossier/cli/ds'), { CLAUDE_CODE_SESSION_ID: 'shared' })
  const file = omp('new', 'greeting', '--base', 'main')
  const dir = dirname(file)
  assert.equal(dirname(dir), join(main, '.scratchpad/dossier'))
  writeFileSync(file, plan)
  assert.match(pi(1, 'close', 'premature'), /open tasks;[^\n]*\n- O2 next A Add greeting/)
  assert.equal(read(file), plan.trim())
  claude('check', '--baseline')
  omp('anchors')
  writeFileSync(join(work, 'greeting.txt'), 'Hello\n')
  git('add', 'greeting.txt')
  git('commit', '-qm', `fixup! ${title}`)
  pi('verify', 'O2')
  claude('done', 'O2')

  const head = git('rev-parse', 'HEAD')
  const tree = git('rev-parse', 'HEAD^{tree}')
  const pack = read(omp('pack', 'review'))
  const findings = join(dir, `reviewer-${git('rev-parse', '--short=7', 'HEAD')}.md`)
  const reviewed = `REVIEWED: ${work} greeting main..${head}`
  assert.ok(pack.includes(`Write your findings to this file: ${findings}\n`))
  assert.ok(pack.includes(reviewed))
  const probe = /git diff --no-ext-diff .+$/m.exec(pack)?.[0]
  checkCall(getRole('whetstone:reviewer'), 'bash', { command: probe })
  assert.match(run(work, 'sh', '-c', probe ?? 'false'), /^\+Hello$/m, 'the native reviewer may run the diff that the pack prints')
  assert.match(pack, /^\+Hello$/m)
  const evidence = `greeting.txt:1: minor: check punctuation.\n${reviewed}\n`
  writeFileSync(findings, `${evidence}VERDICT: CHANGES\n`)
  assert.match(pi(2, 'record', 'review', findings), /says VERDICT: CHANGES, but its finding lines say PASS/)
  assert.doesNotMatch(read(file), /^state: ship$/m)
  writeFileSync(findings, `${evidence}VERDICT: PASS\n`)
  claude('record', 'review', findings)
  assert.match(read(file), /^state: ship$/m)
  const reviews = join(main, '.git/reviews.jsonl')
  for (const ds of [omp, pi, claude]) assert.match(ds('turn'), /^next: \/dossier:ship — review the branch\n/)
  assert.equal(existsSync(reviews), false)
  const pins = ['omp-shared', 'pi-shared', 'shared']
  assert.deepEqual(read(join(dir, '.sessions')).split('\n').sort(), pins)
  for (const pin of pins) assert.equal(read(join(state, 'sessions', pin)), dir)

  // Replay the independent hook's record, not a second copy of the findings.
  const record = { time: '2026-12-15 12:00', agent: 'whetstone:reviewer', branch: 'greeting', base: 'main', head, tree, patch: '', verdict: 'PASS', findings }
  writeFileSync(reviews, `${JSON.stringify(record)}\n`)
  assert.match(pi('turn'), /ds shape folds 1 fixup!/)
  const fresh = read(claude('pack', 'review'))
  assert.match(fresh, /^\+Hello$/m, 'a saved PASS does not empty the next pack')
  const target = /^Write your findings to this file: (.+)$/m.exec(fresh)?.[1]
  assert.ok(target && target !== findings && !existsSync(target))
  assert.equal(read(findings), `${evidence}VERDICT: PASS`)
  claude('shape')
  const tip = git('rev-parse', 'HEAD')
  assert.notEqual(tip, head)
  assert.equal(git('rev-parse', 'HEAD^{tree}'), tree)
  assert.match(claude('turn'), /land greeting\nturn: go/)
  assert.deepEqual(JSON.parse(pi('ship-args')), { repo: work, branch: 'greeting', base: 'main', title })
  git('push', '-q', 'origin', 'greeting')
  assert.match(omp('turn'), /^next: ds ci\nturn: go/)
  writeFileSync(
    join(root, 'gh'),
    `#!/bin/sh
case "$*" in
  'repo view team/example --json parent') echo '{}' ;;
  'run list --repo team/example --commit ${tip} --json '*) echo '[{"databaseId":1,"name":"ci","status":"completed","conclusion":"success"}]' ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  )
  assert.match(pi('ci'), /^CI: OK/)
  assert.match(claude('turn'), /turn: stop\ncard: \/dossier:close/)
  run(main, 'git', 'merge', '-q', '--ff-only', 'greeting')
  run(main, 'git', 'push', '-q', 'origin', 'main')
  assert.match(omp('turn'), /turn: go\ncard: \/dossier:close/)
  pi('close', 'greeted')
  assert.equal(existsSync(dir), false)
  assert.match(read(join(dirname(dir), '_archive', basename(dir), 'DOSSIER.md')), /^state: done$/m)
  assert.match(read(join(main, '.scratchpad/OPEN-WORK.md')), /^- O1 done A .*greeted$/m)
  assert.equal(git('rev-parse', 'HEAD'), tip)
  assert.equal(existsSync(join(work, '.scratchpad')), false)
  assert.equal(read(reviews), JSON.stringify(record))
})
