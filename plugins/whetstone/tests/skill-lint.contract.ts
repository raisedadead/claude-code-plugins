const tidy = '/w/skills/tidy/SKILL.md'
const skill = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`
const clean = { [tidy]: skill('tidy', 'Tidies files. Use when the user says "tidy up".') }
const failing = { [tidy]: skill('tidy', 'Tidies files.') }
const missingTrigger = "FAIL tidy: description has no 'Use when' / 'Invoke when' trigger clause"
export const guidePointer = 'Open the whetstone:skill-smith skill for its writing guide'

export type LintCase = {
  name: string
  entries: string[] | 'EACCES'
  priorContext?: string
  steps: {
    operation: 'write' | 'edit' | 'read'
    path: string
    files: Record<string, string>
    finding: string | null
    excludes?: string
    pointer?: true
    session?: string
    agent?: string
  }[]
  reads?: string[]
}

export const skillLintCases: LintCase[] = [
  {
    name: 'a write reports a missing trigger, an edit fixes it, and a later edit reports it again',
    entries: ['tidy'],
    steps: [
      { operation: 'write', path: tidy, files: failing, finding: missingTrigger, pointer: true },
      { operation: 'edit', path: tidy, files: clean, finding: null },
      { operation: 'edit', path: tidy, files: failing, finding: missingTrigger },
    ],
    reads: [tidy, tidy, tidy],
  },
  {
    name: 'a folded or quoted description keeps literal punctuation; an unquoted colon-space is a YAML error',
    entries: ['tidy'],
    steps: [
      {
        operation: 'write',
        path: tidy,
        files: { [tidy]: skill('tidy', 'Use when given this: file') },
        finding: 'FAIL tidy: frontmatter value is not YAML-safe',
        pointer: true,
      },
      { operation: 'edit', path: tidy, files: { [tidy]: skill('tidy', "'Use when given this: file'") }, finding: null },
      { operation: 'edit', path: tidy, files: { [tidy]: skill('tidy', '>-\n  Use when given\n  this: file\nargument-hint: file') }, finding: null },
    ],
  },
  {
    name: 'a renamed skill warns about an invalid name, then distinguishes first-person prose from user quotes',
    entries: ['tidy'],
    steps: [
      { operation: 'write', path: tidy, files: { [tidy]: skill('Old_Name', 'Use when asked.') }, finding: 'breaks the kebab charset', pointer: true },
      {
        operation: 'edit',
        path: tidy,
        files: { [tidy]: skill('tidy', 'I tidy files. Use when asked.') },
        finding: 'WARN tidy: description reads first-person',
      },
      { operation: 'edit', path: tidy, files: { [tidy]: skill('tidy', 'Use when the user says "I need a tidy folder".') }, finding: null },
      { operation: 'edit', path: tidy, files: { [tidy]: '---\nname: tidy\n---\n' }, finding: 'FAIL tidy: frontmatter has no description' },
    ],
  },
  {
    name: 'a folder that cannot be listed still lints the file and keeps prior context',
    entries: 'EACCES',
    priorContext: 'bug nag',
    steps: [{ operation: 'write', path: tidy, files: failing, finding: 'FAIL tidy:', pointer: true }],
  },
  {
    name: 'a shared trigger warns only for the edited skill',
    entries: ['tidy', 'sweep', 'README.md'],
    steps: [
      {
        operation: 'edit',
        path: tidy,
        files: { ...clean, '/w/skills/sweep/SKILL.md': skill('sweep', 'Sweeps files. Use when the user says "tidy up".') },
        finding: 'WARN tidy: trigger phrase "tidy up" is also in sweep',
        excludes: 'WARN sweep:',
        pointer: true,
      },
    ],
  },
  {
    name: 'unrelated paths are not read, and a clean skill then gets only the guide pointer',
    entries: ['tidy'],
    steps: [
      { operation: 'write', path: '/w/src/SKILL.md.bak', files: clean, finding: null },
      { operation: 'write', path: '/w/notes/SKILL.md', files: clean, finding: null },
      { operation: 'write', path: tidy, files: clean, finding: null, pointer: true },
    ],
    reads: [tidy],
  },
  {
    name: 'reading a failing skill and writing an unreadable skill give no context and keep the guide pointer',
    entries: ['tidy'],
    steps: [
      { operation: 'read', path: tidy, files: failing, finding: null },
      { operation: 'write', path: tidy, files: {}, finding: null },
      { operation: 'write', path: tidy, files: clean, finding: null, pointer: true },
    ],
    reads: [tidy, tidy],
  },
  {
    name: 'the guide pointer shows once a session, and again for another session',
    entries: ['tidy'],
    priorContext: 'bug nag',
    steps: [
      { operation: 'write', path: tidy, files: clean, finding: null, pointer: true },
      { operation: 'edit', path: tidy, files: clean, finding: null },
      { operation: 'edit', path: tidy, files: failing, finding: missingTrigger },
      { operation: 'edit', path: tidy, files: clean, finding: null, pointer: true, session: 'other' },
    ],
  },
]
