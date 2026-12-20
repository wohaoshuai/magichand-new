import { randomUUID } from 'node:crypto'
import type { SessionRecord, TaskNode } from '../shared/types'

export interface DispatchPlan {
  /** DSH session that will execute this node. */
  dshSessionId: string
  /** True when this differs from the tree's main DSH session. */
  forked: boolean
  /** Other nodes that are queued/running in the same project tree. */
  activeNodes: TaskNode[]
  /** Closest inherited DSH session before applying busy/unavailable fallbacks. */
  preferredDshSessionId: string
}

/** Walk from the node's parent up the tree to find the closest execution session. */
export function findPreferredDshSessionId(
  node: TaskNode,
  session: SessionRecord,
  byId: Map<string, TaskNode>,
): string {
  const seen = new Set<string>([node.id])
  let parentId = node.parentId
  while (parentId && !seen.has(parentId)) {
    seen.add(parentId)
    const parent = byId.get(parentId)
    if (!parent) break
    if (parent.execDshSessionId) return parent.execDshSessionId
    parentId = parent.parentId
  }
  return session.dshSessionId
}

/**
 * A project should never be blocked by a running turn. Reuse the inherited
 * DSH session when it is idle; otherwise fork a new DSH session that receives
 * the full tree context and runs in parallel. The agent in that session gets
 * the active task list so it can decide whether parallel work is safe.
 */
export function planExecution(input: {
  node: TaskNode
  session: SessionRecord
  sessionNodes: TaskNode[]
  busyDshSessionIds: Set<string>
  unavailableDshSessionIds: Set<string>
  newSessionId?: () => string
}): DispatchPlan {
  const { node, session, sessionNodes, busyDshSessionIds, unavailableDshSessionIds } = input
  const byId = new Map(sessionNodes.map((item) => [item.id, item]))
  // A continued task must prefer the DSH session that held the interrupted
  // work so the agent keeps that conversation's context. Fresh follow-ups keep
  // inheriting from their parent as before.
  const ownDshSessionId = node.resumeRequested ? node.execDshSessionId : undefined
  const preferredDshSessionId =
    ownDshSessionId ?? findPreferredDshSessionId(node, session, byId)
  const activeNodes = sessionNodes.filter(
    (item) =>
      item.id !== node.id && (item.status === 'queued' || item.status === 'running') && item.kind !== 'thought',
  )
  const canReuse =
    !busyDshSessionIds.has(preferredDshSessionId) &&
    !unavailableDshSessionIds.has(preferredDshSessionId)
  const dshSessionId = canReuse
    ? preferredDshSessionId
    : (input.newSessionId?.() ?? `session-${randomUUID()}`)
  return {
    dshSessionId,
    forked: dshSessionId !== session.dshSessionId,
    activeNodes,
    preferredDshSessionId,
  }
}
