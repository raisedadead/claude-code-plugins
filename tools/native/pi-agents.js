import { Agent } from '@earendil-works/pi-agent-core'
import register from './runtime/native/pi-roles.ts'
import workflow from './runtime/workflows/verify-claims.js'

export default function specialists(pi) {
  register(pi, Agent, workflow)
}
