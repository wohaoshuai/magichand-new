import type { Router } from 'express'
import type { RuntimeInfo, TaskNode, TurnCost } from '../shared/types'
import { discover } from '../integrations/registry.mjs'
import type { DshBridge } from './dsh-bridge'
import type { SessionContextInfo } from './dispatch-plan'
import type { ForestStore } from './store'

export interface HistoricalTurnCost extends TurnCost {
  prompt: string
  startedAt: string
  completedAt: string
}
export interface ChatRef { id: string; title?: string; turnId?: string }
export interface SessionSnapshot {
  chats?: Record<string, ChatRef>
  chatHint?: string
  sessionContext?: Record<string, SessionContextInfo>
}
export type Target = Pick<RuntimeInfo, 'model' | 'provider'>
export interface IntegrationHost {
  request: DshBridge['request']
  storeDir: string
}
export interface Integration {
  contextCapabilities?: import('./context-policy').ContextCapabilities
  initialize?(store: ForestStore): void
  resolveWork?(id: string): Promise<string | undefined>
  routes?(router: Router, store: ForestStore): void
  snapshot?(): SessionSnapshot
  modelAware?: boolean
  incrementalSync?: boolean
  modelBadge?(model: string): TaskNode['execBadge']
  promptParams?(options: Target & { forkFromSessionId?: string }): Record<string, unknown>
  history?(result: unknown): HistoricalTurnCost[]
}
export type IntegrationFactory = (host: IntegrationHost) => Integration

export async function connectIntegration(serverName: string, host: IntegrationHost) {
  const entry = discover().byName.get(serverName)
  if (!entry) return undefined
  const { default: create }: { default: IntegrationFactory } = await import(new URL('server.ts', entry.base).href)
  return { ...create(host), id: entry.id }
}
