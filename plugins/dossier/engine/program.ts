import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { header, replaceSection, section, table } from './plan.ts'
import type { Row } from './rows.ts'
import { dossierHome, ledgerFiles, read, registerFile } from './store.ts'

export const CHECK_LANE = 'check'
export const RESULT = /\bdone when\s+(\S.*)$/i

export function hasDossier(root: string, id: string): boolean {
  return ledgerFiles(root).some((file) => file !== registerFile(root) && header(read(file)).row === id)
}

export const SLUG = /^[a-z0-9][a-z0-9-]{0,39}$/
export type MapLine = { id: string; lane: string; brief: string }

export const programHome = (root: string): string => join(dossierHome(root), '_programs')
export const programFile = (root: string, slug: string): string => join(programHome(root), slug, 'PROGRAM.md')
export const programArchive = (root: string, slug: string): string => join(programHome(root), '_archive', slug)

export function programs(root: string): string[] {
  const home = programHome(root)
  if (!existsSync(home)) return []
  return readdirSync(home)
    .filter((slug) => existsSync(programFile(root, slug)))
    .sort()
}

export function page(title: string): string {
  return [`# Program: ${title}`, '', '## Goal', '', '## Decisions', '', '## Map', '', '| line | lane | brief |', '|---|---|---|', '', '## Notes', ''].join('\n')
}

export function mapLines(text: string): MapLine[] {
  return table(section(text, 'Map')).map(([id = '', lane = '', brief = '']) => ({ id, lane, brief }))
}

export type Was = { state: 'now' | 'next' | 'wait'; tail: string }

export function pausedTail(slug: string, reason: string, was: Row): string {
  return `paused: ${reason} (program ${slug}; was ${was.state}${was.tail ? ` · ${was.tail}` : ''})`
}

const PAUSE = /^paused: .*? \(program ([a-z0-9][a-z0-9-]*); was (now|next|wait)(?: · (.*))?\)$/s

export function pausedBy(tail: string): { slug: string; was: Was } | undefined {
  const found = PAUSE.exec(tail)
  const [, slug = '', state = '', was = ''] = found ?? []
  return found ? { slug, was: { state: state as Was['state'], tail: was } } : undefined
}

export function resumeHint(line: Row): string {
  const by = pausedBy(line.tail)
  return by ? `ds program resume ${by.slug}` : `ds set ${line.id} next --who A`
}

export function mapsNaming(root: string, id: string): MapLine[] {
  return programs(root).flatMap((slug) => mapLines(read(programFile(root, slug))).filter((line) => line.id === id))
}

const cell = (text: string): string => text.replace(/\s+/g, ' ').trim().replace(/\|/g, '\\|')

export function addMapLine(text: string, line: MapLine): string {
  const body = section(text, 'Map') || '| line | lane | brief |\n|---|---|---|'
  return replaceSection(text, 'Map', `${body}\n| ${line.id} | ${cell(line.lane)} | ${cell(line.brief)} |`)
}
