import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildWorkflow } from '../../../tools/native/workflow.ts'
import type { Workflow } from '../native/research.ts'

// Load the same module the builder ships, without installing either host.
export async function nativeWorkflow(): Promise<Workflow> {
  const root = mkdtempSync(join(tmpdir(), 'native research-'))
  try {
    const file = join(root, 'verify-claims.mjs')
    const source = readFileSync(join(import.meta.dirname, '../workflows/verify-claims.js'), 'utf8')
    writeFileSync(file, buildWorkflow(source))
    return (await import(pathToFileURL(file).href)).default
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
