export function buildWorkflow(source: string): string {
  const metadata = /^export const meta = \{[\s\S]*?\r?\n\}\s*/.exec(source)
  if (!metadata) throw new Error('Unexpected verify-claims workflow metadata')
  return `export default async function verifyClaims(args, agent, parallel, log, phase) {\n${source.slice(metadata[0].length)}\n}\n`
}
