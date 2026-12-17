import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Host, registerLint } from './lint.ts'

export default function register(host: Host): void {
  registerLint(host, ({ input }) => {
    if (typeof input.path !== 'string') return []
    const path = input.path.replace(/[\u00a0\u2000-\u200a\u202f\u205f\u3000]/g, ' ').replace(/^@/, '')
    if (path.startsWith('~/')) return [join(homedir(), path.slice(2))]
    if (path.startsWith('file://')) return [fileURLToPath(path)]
    return [path]
  })
}
