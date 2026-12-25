import { Refusal } from '../engine/sh.ts'
import { cmdAnchors, cmdDone, cmdIntegrate, cmdLanes, cmdMission, cmdNext, cmdVerify } from './build.ts'
import { cmdCi, cmdHandoff, cmdRows, cmdStage, cmdStatus, cmdTurn } from './handoff.ts'
import { type Args, cmdAdd, cmdAmend, cmdCheck, cmdLint, cmdLog, cmdNew, cmdPackPlan, cmdPath, cmdPin, cmdRecordPlan, cmdSet, cmdTriage } from './plan.ts'
import { cmdProgramAdd, cmdProgramClose, cmdProgramNew, cmdProgramPause, cmdProgramResume, cmdProgramStatus } from './program.ts'
import { cmdClose, cmdPackReview, cmdRecordReview, cmdShape, cmdShipArgs } from './ship.ts'
import { cmdShow } from './show.ts'

type Command = { run: (cwd: string, args: Args) => string; usage: string }

export const COMMANDS: Record<string, Command> = {
  triage: {
    run: cmdTriage,
    usage:
      'triage [--json] [--start]  lines ticked in Reminders, what waits on you, later work that is now due, tasks with no recent work, lines out of shape, live dossiers; --start prints only ticked lines, due work, lines out of shape and changed plans',
  },
  new: {
    run: cmdNew,
    usage: 'new <slug> [--branch b] [--base b] [--adopt O<N>]  folder, plan file, branch name, worklog; --adopt makes a ready register line the dossier line',
  },
  add: {
    run: cmdAdd,
    usage: 'add "<title>" [--who A|H] [--state s] [--tail t] [--register]  a task, or with --register a line of the open-work list, with the next O number',
  },
  set: { run: cmdSet, usage: 'set <id> <state> [tail] [--who A|H]  change the state of a task or a line' },
  log: { run: cmdLog, usage: 'log "<note>"  a line in the worklog' },
  lint: { run: cmdLint, usage: 'lint  check the plan file' },
  check: {
    run: cmdCheck,
    usage: 'check [--baseline]  run the checks; with --baseline each non-guard check must fail, and each check with a samples/<name>/ folder runs there too',
  },
  'pack plan': { run: cmdPackPlan, usage: 'pack plan  one file for the plan checker' },
  'record plan': { run: cmdRecordPlan, usage: 'record plan <findings>  store the plan check verdict and the checked text (exit 1: CHANGES)' },
  amend: { run: cmdAmend, usage: 'amend <rulings>  check the plan again by code after a ruling on each block, or after an edit' },
  anchors: { run: cmdAnchors, usage: 'anchors  one empty commit per planned commit, on the dossier branch' },
  lanes: { run: cmdLanes, usage: 'lanes [--json]  planned commits grouped by paths that do not overlap' },
  next: { run: cmdNext, usage: 'next  the next ready agent task (exit 3: none is ready; exit 4: none left)' },
  mission: { run: cmdMission, usage: 'mission <id>  the task file for a task' },
  verify: { run: cmdVerify, usage: 'verify <id>  the checks of the task, guard checks, commit form and planned paths' },
  done: { run: cmdDone, usage: 'done <id> [--cite "<decision>"]  mark a verified task done' },
  integrate: { run: cmdIntegrate, usage: 'integrate <lane>  rebase a lane onto the dossier branch' },
  'pack review': { run: cmdPackReview, usage: 'pack review [--base b] [--agent a]  one file for the reviewer' },
  'record review': { run: cmdRecordReview, usage: 'record review <findings>  log the verdict; a PASS sets state ship' },
  shape: { run: cmdShape, usage: 'shape  fold fixup! commits into the planned commits' },
  'ship-args': { run: cmdShipArgs, usage: 'ship-args  the worktree path, branch, base and PR title as JSON' },
  close: {
    run: cmdClose,
    usage:
      'close [--drop] "<one line>"  close the dossier and move it to _archive; a plan with a planned commit needs a reviewer PASS (for the branch tip in the review record, or for a tip that is not visible here a record review PASS line in the worklog), and --drop closes it as dropped with the reason and no review',
  },
  handoff: { run: cmdHandoff, usage: 'handoff  the next step for this dossier, one line per step' },
  turn: {
    run: cmdTurn,
    usage: 'turn  the handoff lines, then turn: go or turn: stop, then one card: line per Do card step; writes nothing',
  },
  stage: {
    run: cmdStage,
    usage:
      'stage [<branch>]  one line of JSON, {slug, state, held, next, root}, of the live dossier of the branch (default: of this work tree) or of its lane, also from the ledger of another repo, or {} with none (exit 1: a ledger cannot be read); writes nothing',
  },
  status: {
    run: cmdStatus,
    usage:
      'status  one line per dossier: slug · stage · done/tasks · next task · [H] tasks that wait on the operator, or held: and its line; the dossier of this branch, else every live one, and any live dossier of the ledger of another repo whose branch, or a lane of it, this repo holds; writes nothing',
  },
  rows: {
    run: cmdRows,
    usage:
      'rows --json [--session <id>]  JSON: each live dossier with its stage, counts, hold, the tasks that wait on the operator and its open tasks with their notes; pinned marks the one dossier that session works on, also from another repo or outside a repo; writes nothing',
  },
  show: {
    run: cmdShow,
    usage:
      'show [<slug>] --json  JSON: one dossier in full, live or archived: plan sections, checks with their last results, tasks with notes, reviews, worklog, sessions; a live dossier wins a shared slug, and a full dated name picks an archived one; writes nothing',
  },
  ci: {
    run: cmdCi,
    usage:
      'ci  wait for the CI runs of the branch tip, pushed on the branch or on the base (exit 1: a run failed; exit 2: the tip is not pushed, or gh failed; exit 3: a run waits for approval or has not ended)',
  },
  path: { run: cmdPath, usage: 'path  the live dossier folder' },
  pin: { run: cmdPin, usage: 'pin --from <session> --session <session>  give the new session the dossier pin of the old one, after a /clear' },
  'program new': { run: cmdProgramNew, usage: 'program new <slug> "<title>"  the program page, .scratchpad/dossier/_programs/<slug>/PROGRAM.md' },
  'program add': {
    run: cmdProgramAdd,
    usage:
      'program add <slug> "<title>" [--after O1,O2] [--who A|H] [--lane L] --brief "<goal>, because <reason>. done when <result>"  a register line and its line on the map; --line O<N> maps an existing line; an agent line finishes only through its dossier, except a check (--lane check)',
  },
  'program status': {
    run: cmdProgramStatus,
    usage:
      'program status [<slug>] [--json]  each part of the program by group: done, dropped, now, waits on you, next, waiting, paused, later, fix the page; with several programs and no slug, one line each; --json prints { programs: [{ slug, state (active, paused or finished), done, total, yours, ready, blocked, next? }] }, and with a slug also lines: [{ id, state?, who?, title?, tail?, lane, brief, group, slug?, name? }]; writes nothing',
  },
  'program pause': {
    run: cmdProgramPause,
    usage:
      'program pause <slug> "<reason>"  set each open line on the map (now, next, or a wait that is not paused) to wait with the tail "paused: <reason> (program <slug>; was <state> · <tail>)"; the owner stays; a line that cannot be written stops the whole command with nothing written',
  },
  'program resume': {
    run: cmdProgramResume,
    usage:
      'program resume <slug>  give each line that ds program pause wrote its state and tail back, with the owner it has now; a paused line written another way stays and is named',
  },
  'program close': {
    run: cmdProgramClose,
    usage:
      'program close <slug> "<one line>"  when every line on the map is done or dropped, write the line under the title and move the program folder to _programs/_archive',
  },
}

const VALUE_FLAGS = new Set([
  'dossier',
  'who',
  'state',
  'tail',
  'branch',
  'base',
  'cite',
  'agent',
  'session',
  'from',
  'adopt',
  'after',
  'lane',
  'brief',
  'line',
])

export function parse(argv: string[]): Args {
  const args: Args = { _: [], flags: {} }
  for (let i = 0; i < argv.length; i += 1) {
    const word = argv[i] ?? ''
    if (!word.startsWith('--')) {
      args._.push(word)
      continue
    }
    const [name = '', inline] = word.slice(2).split(/=(.*)/s)
    if (inline !== undefined) args.flags[name] = inline
    else if (VALUE_FLAGS.has(name)) {
      const value = argv[i + 1]
      if (value === undefined) throw new Refusal(`--${name} needs a value`, 2)
      args.flags[name] = value
      i += 1
    } else args.flags[name] = true
  }
  return args
}

export function help(): string {
  return ['usage: ds <command>', '', ...Object.values(COMMANDS).map((c) => `  ds ${c.usage}`)].join('\n')
}

export function main(
  argv: string[],
  cwd = process.cwd(),
  out: (text: string) => unknown = (text) => process.stdout.write(`${text}\n`),
  err: (text: string) => unknown = (text) => process.stderr.write(`${text}\n`),
): number {
  const [first = '', second = '', ...rest] = argv
  const pair = `${first} ${second}`
  const name = COMMANDS[pair] ? pair : first
  const command = COMMANDS[name]
  if (first === 'help' || first === '--help') {
    out(help())
    return 0
  }
  if (!command) {
    err(help())
    return 2
  }
  try {
    const args = parse(COMMANDS[pair] ? rest : argv.slice(1))
    out(args.flags.help !== undefined || args._.includes('-h') ? `usage: ds ${command.usage}` : command.run(cwd, args))
    return 0
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    err(`ds ${name}: ${error.message}`)
    return error.code
  }
}
