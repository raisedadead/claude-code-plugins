import { existsSync, realpathSync, renameSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import {
  changedPaths,
  clean,
  commitsIn,
  conflicted,
  defaultBase,
  fixupTarget,
  mergeBase,
  missingReview,
  onRemote,
  REVIEWER,
  role,
  sameBranch,
  SECURITY_REVIEWER,
  tree as treeOf,
  worktreeOf,
} from '../engine/branch.ts'
import { checks, commits, edges, header, replaceSection, rows, section, setHeader, setRow } from '../engine/plan.ts'
import { formatRow } from '../engine/rows.ts'
import { git, gitTry, Refusal, run } from '../engine/sh.ts'
import {
  claimsBranch,
  currentBranch,
  type Dossier,
  dossierHome,
  ledgerRoot,
  liveDossiers,
  log,
  moveClosedPin,
  now,
  pinSession,
  read,
  readOr,
  REGISTER_HEAD,
  registerFile,
  resolveDossier,
  scratch,
  workTree,
  worklog,
  write,
} from '../engine/store.ts'
import { render, triage, writeLaterView } from '../engine/triage.ts'
import { tipOf } from './handoff.ts'
import { type Args, checkedVerdict, dossierOf, findingsOf, flag, guard, lastPlanCheck, REVIEW_LABELS, runChecks, workOn } from './plan.ts'

function optionalDossier(cwd: string, args: Args): Dossier | undefined {
  let dossier: Dossier
  try {
    dossier = resolveDossier(cwd, flag(args, 'dossier'))
  } catch (error) {
    if (flag(args, 'dossier')) throw error
    return undefined
  }
  const own = header(read(dossier.file)).branch
  const branch = currentBranch(cwd)
  const picked = flag(args, 'dossier') || process.env.DS_DOSSIER || (own && (sameBranch(own, branch) || branch.startsWith(`${own}-lane-`)))
  if (picked) pinSession(dossier)
  return dossier
}

function baseOf(cwd: string, args: Args, dossier?: Dossier): string {
  return flag(args, 'base') ?? (dossier ? header(read(dossier.file)).base : undefined) ?? defaultBase(cwd)
}

export function cmdPackReview(cwd: string, args: Args): string {
  const dossier = optionalDossier(cwd, args)
  const tree = workTree(cwd)
  const base = baseOf(cwd, args, dossier)
  const branch = currentBranch(tree)
  if (!branch) throw new Refusal('HEAD is detached: run git switch <branch>, then ds pack review')
  const from = mergeBase(tree, base)
  const head = git(tree, 'rev-parse', 'HEAD')
  if (from === head) throw new Refusal(`nothing to review: ${branch} has no commit past ${base}. Run ds pack review in the worktree of the branch`)
  const agent = flag(args, 'agent') ?? REVIEWER
  const diff = git(tree, 'diff', from, head)
  const reviewed = `REVIEWED: ${tree} ${branch} ${base}..${head}`
  const out = dossier ? join(dossier.dir, 'pack-review.md') : join(scratch(ledgerRoot(cwd)), 'tmp', `pack-review-${branch.replace(/\//g, '-')}.md`)
  const stem = join(dirname(out), `${role(agent).replace(/[^\w-]/g, '-')}-${git(tree, 'rev-parse', '--short=7', head)}`)
  let findings = `${stem}.md`
  for (let attempt = 2; existsSync(findings); attempt++) findings = `${stem}-${attempt}.md`
  const parts = [`# Review pack: ${branch}`, '', `Write your findings to this file: ${findings}`, 'Copy the next line into it as it is.', '', reviewed, '']
  parts.push(`Read the diff yourself: git -C ${tree} diff ${base}...${head}. The text below is context.`)
  parts.push(`On omp or Pi, run this in the repo instead: git diff --no-ext-diff --no-textconv ${from}..${head}`)
  parts.push('End the file with one line: VERDICT: PASS or VERDICT: CHANGES.', '')
  if (dossier) {
    const text = read(dossier.file)
    const result = runChecks(cwd, dossier, false)
    const guards = checks(text).checks.filter((c) => c.guard)
    parts.push('## Goal', '', section(text, 'Goal'), '', '## Scope', '', section(text, 'Scope'), '')
    parts.push('## Invariants (guard checks)', '', ...(guards.length ? guards.map((c) => `- ${c.name}: \`${c.command}\``) : ['None.']), '')
    parts.push('## Edge cases', '', ...edges(text).map((e) => `- ${e.text} → ${e.refs.join(' ')}`), '')
    parts.push('## Check output', '', '```', result.text, '```', '')
    const last = lastPlanCheck(cwd, dossier)
    if (last?.verdict === 'CHANGES' && existsSync(last.findings))
      parts.push('## Plan check findings', '', ...findingsOf(read(last.findings)).map((f) => `- ${f.kind} ${f.n}: ${f.line}`), '')
    const rulings = readOr(join(dossier.dir, 'rulings.md'))
    if (rulings) parts.push('## Rulings on the findings', '', rulings.trim(), '')
  }

  parts.push(`## Diff from ${base}`, '', '```diff', diff, '```')
  write(out, parts.join('\n'))

  if (dossier) log(dossier, 'pack review')
  return out
}

const quoted = (path: string): string => `'${path.replace(/'/g, "'\\''")}'`

function unlogged(cwd: string): string {
  const live = gitTry(cwd, 'rev-parse', '--git-dir').code === 0 ? liveDossiers(ledgerRoot(cwd)) : []
  if (live.length > 1) return `; several dossiers are live, nothing logged: run this again with --dossier <slug>, one of ${live.map((d) => d.slug).join(', ')}`
  return '; no dossier found for this branch, nothing logged: to log it, run this again with DS_ROOT set to the main checkout that holds the dossier'
}

export function cmdRecordReview(cwd: string, args: Args): string {
  const path = args._[0]
  if (!path || !existsSync(path)) throw new Refusal('usage: ds record review <findings file>', 2)
  const dossier = optionalDossier(cwd, args)
  const findings = read(path)
  const verdict = checkedVerdict(findings, REVIEW_LABELS)
  const note = dossier ? '' : unlogged(cwd)
  if (verdict === 'PASS') {
    const tree = gitTry(cwd, 'rev-parse', '--show-toplevel').out.trim()
    const lines = [...findings.matchAll(/^REVIEWED: (\/.+) (\S+) \S+\.\.(\S+)\s*$/gm)]
    const here = lines.filter(([, repo]) => existsSync(repo) && realpathSync(repo) === tree)
    const shas = here.map(([, , , sha]) => sha)
    const own = dossier ? header(read(dossier.file)).branch : undefined
    const reviewed = here.length ? here.map(([, , branch]) => branch) : [currentBranch(cwd)]
    const foreign = own ? reviewed.find((b) => !sameBranch(b, own) && !b.startsWith(`${own}-lane-`)) : undefined
    if (dossier && foreign !== undefined) {
      const away = lines.find((line) => !here.includes(line) && existsSync(join(line[1] ?? '', '.git')) && claimsBranch(dossier, line[2] ?? ''))
      const inWords = here.length ? '; if its dossier is in the ledger of another repo, run this again with DS_ROOT set to the main checkout of that repo' : ''
      const route = away
        ? `; the findings name ${away[2]} in ${away[1]}, so record it there: cd ${quoted(away[1] ?? '')} && DS_ROOT=${quoted(ledgerRoot(cwd))} ds record review ${quoted(resolve(cwd, path))} --dossier ${dossier.slug}`
        : inWords
      throw new Refusal(`the PASS is for ${foreign || 'a detached HEAD'}, not for ${own} or a lane of it${route}`)
    }
    const holds = (sha: string): boolean => /^[0-9a-f]{7,64}$/.test(sha) && gitTry(tree, 'rev-parse', '--verify', `${sha}^{tree}`).out.trim() === treeOf(tree)
    if (shas.length && !shas.some(holds)) throw new Refusal(`no REVIEWED: line of ${tree} has the tree of HEAD; run ds pack review and get a fresh review`)
  }
  if (dossier) {
    log(dossier, `record review ${verdict} ${treeOf(workTree(cwd)).slice(0, 12)} ${path}`)
    if (verdict === 'PASS') write(dossier.file, setHeader(read(dossier.file), 'state', 'ship'))
  }
  if (verdict === 'CHANGES')
    throw new Refusal(
      `REVIEW: CHANGES; fix each accepted finding with a fixup! commit on its done task, or add a task for a new file or design; name in the reply each finding refused or left unfixed that changes the result or leaves a risk, with its reason, and count the rest; findings: ${path}${note}`,
    )
  return dossier ? 'REVIEW: PASS; state is ship' : `REVIEW: PASS${note}`
}

export function cmdShape(cwd: string, args: Args): string {
  const dossier = workOn(cwd, args)
  guard(cwd, dossier)
  const text = read(dossier.file)
  const head = header(text)
  const tree = workTree(cwd)
  if (currentBranch(tree) !== head.branch) throw new Refusal(`switch to ${head.branch} first`)
  if (!clean(tree)) throw new Refusal('commit or stash your changes first')
  const planned = commits(text).map((c) => c.subject)
  const range = commitsIn(tree, `${mergeBase(tree, head.base ?? 'main')}..HEAD`)
  const before = treeOf(tree)
  const fixups = range.filter((c) => fixupTarget(c.subject))
  if (!fixups.length) {
    const started = [...worklog(dossier)].reverse().find((line) => / shape (start|OK) /.test(line))
    const shapedBefore = started?.split(' ').pop()
    if (shapedBefore === before && range.map((c) => c.subject).join('\n') === planned.join('\n')) {
      log(dossier, `shape OK ${before}`)
      return 'SHAPE: OK (already shaped)'
    }
  }
  for (const commit of range) {
    const target = fixupTarget(commit.subject) ?? commit.subject
    if (!planned.includes(target)) throw new Refusal(`${commit.sha.slice(0, 7)} "${commit.subject}" is not a planned commit or a fixup! of one`)
  }
  for (const subject of planned) {
    if (range.filter((c) => c.subject === subject).length !== 1) throw new Refusal(`"${subject}" needs exactly one anchor commit; run ds anchors`)
    if (!range.some((c) => fixupTarget(c.subject) === subject)) {
      const anchor = range.find((c) => c.subject === subject)
      if (!anchor || !changedPaths(tree, anchor.sha).length) throw new Refusal(`planned commit "${subject}" has no work; drop it from the plan or build it`)
    }
  }
  let onto = mergeBase(tree, head.base ?? 'main')
  for (const commit of range) if (onRemote(tree, commit.sha)) onto = commit.sha
  const rewritten = range.slice(range.findIndex((c) => c.sha === onto) + 1)
  const pushed = range.slice(0, range.length - rewritten.length).map((c) => c.subject)
  for (const fix of fixups) {
    if (pushed.includes(fixupTarget(fix.subject) ?? '') && !rewritten.some((c) => c.subject === fixupTarget(fix.subject))) {
      throw new Refusal(`"${fixupTarget(fix.subject)}" is already pushed; plan the fix as a new commit`)
    }
  }
  const orig = git(tree, 'rev-parse', 'HEAD')
  log(dossier, `shape start ${before}`)
  const done = run(['git', 'rebase', '-i', '--autosquash', onto], tree, { env: { GIT_SEQUENCE_EDITOR: 'true', GIT_EDITOR: 'true' } })
  if (done.code !== 0) {
    const paths = conflicted(tree)
    if (paths.length) throw new Refusal(`CONFLICT:\n${paths.join('\n')}\nResolve, git rebase --continue, then run ds shape again`)
    gitTry(tree, 'rebase', '--abort')
    throw new Refusal(`rebase failed: ${done.err.trim()}`)
  }
  const after = commitsIn(tree, `${mergeBase(tree, head.base ?? 'main')}..HEAD`)
  const problems: string[] = []
  if (treeOf(tree) !== before) problems.push('the files changed during shaping')
  if (after.map((c) => c.subject).join('\n') !== planned.join('\n'))
    problems.push(`the subjects differ from the plan:\n${after.map((c) => c.subject).join('\n')}`)
  for (const c of after) if (c.body) problems.push(`"${c.subject}" has a body`)
  if (problems.length) {
    git(tree, 'reset', '--hard', orig)
    throw new Refusal(`SHAPE: refused, history restored\n${problems.join('\n')}`)
  }
  log(dossier, `shape OK ${before}`)
  return `SHAPE: OK, ${after.length} commits`
}

export function cmdShipArgs(cwd: string, args: Args): string {
  const dossier = dossierOf(cwd, args)
  const head = header(read(dossier.file))
  const tree = workTree(cwd)
  return JSON.stringify({ repo: worktreeOf(tree, head.branch ?? '') ?? tree, branch: head.branch, base: head.base, title: head.pr })
}

function needsReview(cwd: string, dossier: Dossier, text: string): void {
  if (!commits(text).length) return
  const head = header(text)
  const branch = head.branch ?? ''
  const base = head.base ?? 'main'
  const tip = tipOf(cwd, branch)
  const missing = tip ? missingReview(cwd, branch, base, tip) : undefined
  const passed = tip
    ? !missing
    : /^- \S+ \S+ record review PASS /.test(
        worklog(dossier)
          .filter((l) => /^- \S+ \S+ record review (PASS|CHANGES) /.test(l))
          .pop() ?? '',
      )
  const security = missing === SECURITY_REVIEWER
  if (!passed)
    throw new Refusal(
      `${branch} has no passing ${security ? `whetstone:${SECURITY_REVIEWER} ` : ''}review ${tip ? 'for its tip' : 'in the worklog'}: run ds pack review${security ? ` --agent whetstone:${SECURITY_REVIEWER}` : ''} and get a fresh review, or close it as dropped with ds close --drop "<reason>"`,
    )
}

export function cmdClose(cwd: string, args: Args): string {
  const dossier = dossierOf(cwd, args)
  const dropping = args.flags.drop === true
  const line = args._.join(' ').trim()
  if (!line) throw new Refusal(`usage: ds close ${dropping ? '--drop "<reason>"' : '"<one line>"'}`, 2)
  const root = ledgerRoot(cwd)
  let text = read(dossier.file)
  const all = rows(text).rows
  const open = all.filter((r) => r.state === 'now' || r.state === 'next')
  if (open.length) throw new Refusal(`open tasks; finish them, set them to later or drop them first:\n${open.map(formatRow).join('\n')}`)
  const target = join(dossierHome(root), '_archive', dossier.name)
  if (existsSync(target)) throw new Refusal(`${target} already exists`)
  if (!dropping) needsReview(cwd, dossier, text)
  const carry = all.filter((r) => r.state === 'wait' || r.state === 'later')
  const own = header(text).row
  const registerText = readOr(registerFile(root), REGISTER_HEAD)
  const ownRow = own ? rows(registerText).rows.find((r) => r.id === own) : undefined
  if (carry.length || ownRow) {
    let register = registerText
    const kept = ownRow?.state === 'drop' && !dropping
    if (ownRow && !kept) register = setRow(register, ownRow, formatRow({ ...ownRow, state: dropping ? 'drop' : 'done', tail: line }))
    const body = section(register, 'Rows')
    if (carry.length) register = replaceSection(register, 'Rows', [body, ...carry.map(formatRow)].filter(Boolean).join('\n'))
    const notes = section(text, 'Notes').split(/^(?=### )/m)
    const moved = notes.filter((block) => carry.some((r) => block.startsWith(`### ${r.id}\n`)))
    if (moved.length) register = replaceSection(register, 'Notes', [section(register, 'Notes'), ...moved.map((b) => b.trim())].filter(Boolean).join('\n\n'))
    write(registerFile(root), register)
  }
  text = setHeader(setHeader(text, 'state', 'done'), 'closed', `${now().slice(0, 10)} ${line}`)
  write(dossier.file, text)
  log(dossier, `close ${line}${carry.length ? `; moved ${carry.map((r) => r.id).join(' ')} to OPEN-WORK.md` : ''}`)
  write(join(dossierHome(root), '_archive', '.keep'), '')
  const closed = realpathSync(dossier.dir)
  renameSync(dossier.dir, target)
  moveClosedPin(root, closed)
  writeLaterView(root)
  return `closed ${dossier.slug} → ${target}\n${render(triage(root))}`
}
