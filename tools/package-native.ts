import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { agentFile, ompName } from '../plugins/whetstone/native/omp-roles.ts'
import { getRole, roleIds } from '../plugins/whetstone/native/roles.ts'
import { buildWorkflow } from './native/workflow.ts'

const [host, plugin, directory, ...extra] = process.argv.slice(2)
if ((host !== 'omp' && host !== 'pi') || (plugin !== 'dossier' && plugin !== 'whetstone') || !directory || extra.length) {
  console.error('usage: node tools/package-native.ts <omp|pi> <dossier|whetstone> <new-directory>')
  process.exit(64)
}

const repo = resolve(import.meta.dirname, '..')
const source = join(repo, 'plugins', plugin)
const output = resolve(directory)
const root = '../../runtime'

function delegation(body: string): string {
  if (!/whetstone:(?:reviewer|gatherer|plan-checker|security-reviewer|whetstone-)|`whetstone-(?:grounder|scout|doubter)`/.test(body)) return ''
  const dispatch =
    host === 'pi'
      ? 'Use whetstone_role with role (full whetstone:<name>), mission and optional evidence (absolute notes path; required for checks and reviews). For a correction, repeat role and evidence with the returned resume handle and the correction as mission.'
      : 'Use task with the packaged agent: whetstone:reviewer becomes whetstone-reviewer, whetstone:whetstone-scout becomes whetstone-scout, and likewise for the other roles. Put `Whetstone evidence: <absolute path>` on its own line in the mission for a notes file (required for checks and reviews). For a correction write to the original agent:// handle.'
  const research =
    host === 'pi'
      ? 'Call whetstone_verify_claims with the workflow arguments.'
      : `For verify-claims in JS eval, use the module’s absolute file URL: \`const { verifyClaims } = await import("${root}/native/omp-run.ts"); print(await verifyClaims(agent, args))\`.`
  const evidence = 'Create the evidence directory first. Check that the child wrote the requested file; a reply alone is not a file or rig approval.'
  return `\n${dispatch} ${evidence}${body.includes('whetstone:verify-claims') ? ` ${research}` : ''}`
}

function nativeSkill(text: string, name: string): string {
  const match = /^---\nname: ([\w-]+)\ndescription: (.+)\n(?:argument-hint: .+\n)?---\n/.exec(text)
  if (match?.[1] !== name) throw new Error(`Unexpected skill frontmatter: ${plugin}/${name}`)
  const body = text
    .slice(match[0].length)
    .trimStart()
    .replaceAll('`$ARGUMENTS`', 'the user’s arguments after the skill invocation')
    .replaceAll(/"\$\{CLAUDE_PLUGIN_ROOT\}"\/bin\/([\w-]+)/g, `'${root}/bin/$1'`)
    .replaceAll(/^([ \t]*(?:FLAKE_TEST_NAME=\S+ )?)(run-slice|flake-runner) /gm, `$1'${root}/bin/$2' `)
    .replaceAll('`claim-check --stdin', `\`'${root}/bin/claim-check' --stdin`)
    .replaceAll('${CLAUDE_PLUGIN_ROOT}', root)
    .replaceAll('CLAUDE_PLUGIN_DATA="${CLAUDE_PLUGIN_DATA}" ', 'CLAUDE_PLUGIN_DATA= ')
    .replaceAll(/`\$\{CLAUDE_PLUGIN_DATA\}\/([\w-]+)`(?:, or into `[^`]+` when that variable is empty)?/g, '`${XDG_CACHE_HOME:-~/.cache}/whetstone/$1`')
    .replaceAll('`vendor/', `\`${root}/skills/${name}/vendor/`)
    .replaceAll('Claude routed it:', 'The host selected it automatically:')
    .replaceAll(' with SendMessage to correct', ' using the correction procedure above to correct')
  const paths =
    'For /skill: or automatic use, resolve relative bundled paths against the host-provided directory of this SKILL.md, not the project. Use absolute paths, shell-quote executables and keep the task’s working directory.'
  const commands =
    plugin === 'dossier'
      ? ` For every \`ds\` command here and in linked instructions, use \`'${root}/bin/ds'\` instead of the ds on PATH.`
      : body.includes('`ds log`')
        ? ' For optional `ds log`, use the executable from the installed dossier-build skill, never PATH.'
        : ''
  const limits = 'If a required agent, workflow, permission or rig tool is unavailable, stop and name it. Do not substitute another role or grant approval.'
  const rig = plugin === 'dossier' && name === 'ship' ? '\nThis package has no rig review hook. Follow the handoff after review; do not land here.' : ''
  return `---\nname: ${plugin}-${name}\ndescription: ${match[2]}\n---\n\n${paths}${commands}\n${limits}${delegation(body)}${rig}\n\n${body}`
}

function build(target: string): void {
  const runtime = join(target, 'runtime')
  const options = { recursive: true, filter: (path: string) => !['node_modules', '.DS_Store'].includes(basename(path)) }
  const copy = (file: string) => cpSync(join(source, file), join(runtime, file), options)
  cpSync(join(repo, 'LICENSE'), join(target, 'LICENSE'))
  cpSync(join(repo, 'tools/native/index.ts'), join(target, 'index.ts'))
  if (host === 'pi') cpSync(join(repo, 'tools/native/pi.ts'), join(target, 'pi.ts'))
  const extensions = [host === 'pi' ? './pi.ts' : './index.ts', `./runtime/native/${host}.ts`]
  const other = host === 'omp' ? /^pi[.-]/ : /^omp[.-]/
  for (const file of readdirSync(join(source, 'native'))) {
    if (file.endsWith('.ts') && !other.test(file)) copy(join('native', file))
  }
  if (plugin === 'dossier') {
    for (const file of ['cli', 'engine', 'FORMAT.md', 'TURN.md', 'ADAPTERS.md']) copy(file)
    mkdirSync(join(runtime, 'bin'))
    writeFileSync(
      join(runtime, 'bin/ds'),
      `#!/bin/sh\nexport DS_SESSION_ID="\${PI_SESSION_ID:+${host}-$PI_SESSION_ID}"\nexec sh "$(dirname "$0")/../cli/ds" "$@"\n`,
      { mode: 0o755 },
    )
  } else {
    for (const file of ['bin', 'scripts', 'hooks/text.ts', 'hooks/skill-lint.ts', 'hooks/claim-check.ts', 'hooks/claim-check-cli.ts']) copy(file)
    cpSync(join(source, 'THIRD_PARTY_NOTICES.md'), join(target, 'THIRD_PARTY_NOTICES.md'))
    copy('agents')
    const workflow = 'workflows/verify-claims.js'
    mkdirSync(join(runtime, 'workflows'))
    writeFileSync(join(runtime, workflow), buildWorkflow(readFileSync(join(source, workflow), 'utf8')))
    if (host === 'omp') {
      mkdirSync(join(target, 'agents'))
      for (const id of roleIds) writeFileSync(join(target, 'agents', `${ompName(id)}.md`), agentFile(getRole(id)), { flag: 'wx' })
      extensions.push('./runtime/native/omp-roles.ts')
    } else {
      cpSync(join(repo, 'tools/native/pi-agents.js'), join(target, 'pi-agents.js'))
      extensions.push('./pi-agents.js')
    }
  }
  for (const entry of readdirSync(join(source, 'skills'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const name = entry.name
    const skill = join('skills', name)
    const dest = join(target, 'skills', `${plugin}-${name}`)
    mkdirSync(dest, { recursive: true })
    for (const file of readdirSync(join(source, skill))) {
      const path = join(skill, file)
      if (file === 'SKILL.md') writeFileSync(join(dest, file), nativeSkill(readFileSync(join(source, path), 'utf8'), name))
      else if (file === 'vendor' || file.startsWith('package') || (file === 'scripts' && name !== 'diagnose')) copy(path)
      else cpSync(join(source, path), join(dest, file), options)
    }
    if (name === 'research-report') {
      const core = join(dest, 'reference/report-core.md')
      writeFileSync(core, readFileSync(core, 'utf8').replaceAll('](../../html-report/', `](../../${plugin}-html-report/`))
    }
  }
  const resources = { extensions, ...(host === 'pi' && { skills: ['./skills'] }) }
  const manifest = { name: `@raisedadead/${plugin}`, private: true, type: 'module', license: 'ISC', [host]: resources }
  writeFileSync(join(target, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

if (output.startsWith(`${source}/`)) throw new Error('Build outside the source plugin directory')
const stage = mkdtempSync(join(dirname(output), `.${basename(output)}-`))
try {
  build(stage)
  mkdirSync(output)
  renameSync(stage, output)
  console.log(output)
} finally {
  rmSync(stage, { recursive: true, force: true })
}
