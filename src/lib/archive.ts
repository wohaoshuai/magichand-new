import type { ForestState, SessionRecord, TaskNode } from '../../shared/types'

export interface ForestPartition {
  /** State containing only trees that are not archived. */
  activeState: ForestState
  activeSessions: SessionRecord[]
  /** Archived trees, most recently archived first. */
  archivedSessions: SessionRecord[]
  archivedNodes: TaskNode[]
}

export function isArchivedSession(session: SessionRecord): boolean {
  return Boolean(session.archivedAt)
}

/**
 * Split the forest into the active working set and the archive. Archived trees
 * keep all of their nodes in storage, but every normal UI surface (forest,
 * activity, mindmap, counts, sequencing) only sees the active state.
 */
export function partitionForest(state: ForestState): ForestPartition {
  const activeSessions = state.sessions.filter((session) => !isArchivedSession(session))
  const archivedSessions = state.sessions
    .filter(isArchivedSession)
    .sort((left, right) => (right.archivedAt ?? '').localeCompare(left.archivedAt ?? ''))
  const activeIds = new Set(activeSessions.map((session) => session.id))
  const archivedIds = new Set(archivedSessions.map((session) => session.id))
  return {
    activeState: {
      ...state,
      sessions: activeSessions,
      nodes: state.nodes.filter((node) => activeIds.has(node.sessionId)),
    },
    activeSessions,
    archivedSessions,
    archivedNodes: state.nodes.filter((node) => archivedIds.has(node.sessionId)),
  }
}

export function sessionHasActiveNodes(nodes: TaskNode[]): boolean {
  return nodes.some((node) => node.status === 'running' || node.status === 'queued')
}
