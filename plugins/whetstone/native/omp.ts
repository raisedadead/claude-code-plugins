import { type Host, registerLint } from './lint.ts'

type Edit = { path?: string; op?: 'create' | 'update' | 'delete'; isError?: boolean }
type Receipt = Edit & { resolvedPath?: string; perFileResults?: Edit[] }

export default function register(host: Host): void {
  registerLint(host, ({ toolName, details }) => {
    const receipt = details as Receipt | undefined
    if (!receipt) return []
    if (toolName === 'write') return receipt.resolvedPath ? [receipt.resolvedPath] : []
    const paths = new Set<string>()
    for (const file of receipt.perFileResults ?? [receipt]) {
      if (!file.isError && file.path && (file.op === 'create' || file.op === 'update')) paths.add(file.path)
    }
    return paths
  })
}
