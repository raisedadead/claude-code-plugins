import { lintSkill, sharedTriggers } from '../skills/skill-smith/scripts/lint-skill.ts'

type SkillFiles = {
  read(path: string): Promise<unknown>
  list(folder: string): Promise<readonly { name: string }[]>
}

const SKILL_FILE = /^(.*)\/skills\/([^/]+)\/SKILL\.md$/

async function siblingSkills(fs: SkillFiles, folder: string, name: string): Promise<{ name: string; text: string }[]> {
  let others: string[]
  try {
    others = (await fs.list(folder)).map((entry) => entry.name).filter((other) => other !== name)
  } catch {
    return []
  }
  const found = await Promise.all(
    others.map(async (other) => {
      try {
        return [{ name: other, text: String(await fs.read(`${folder}/${other}/SKILL.md`)) }]
      } catch {
        return []
      }
    }),
  )
  return found.flat()
}

export async function skillLintReminder(fs: SkillFiles, path: string): Promise<string | undefined> {
  const found = SKILL_FILE.exec(path)
  const name = found?.[2]
  if (!found || !name) return undefined
  let text: string
  try {
    text = String(await fs.read(path))
  } catch {
    return undefined
  }
  const shared = sharedTriggers([{ name, text }, ...(await siblingSkills(fs, `${found[1]}/skills`, name))])
  const lines = [...lintSkill(text, name, []), ...shared.filter((line) => line.startsWith(`WARN ${name}:`))]
  if (!lines.length) return undefined
  return `skill-smith lint for ${path}:\n${lines.join('\n')}\nReminder only, never blocking; whetstone:skill-smith holds the rubric.`
}
