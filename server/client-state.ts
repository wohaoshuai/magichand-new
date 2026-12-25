import type { ForestState } from '../shared/types'

/** Recent activity kept in initial client snapshots (cards/ActivityPanel need 4). */
export const CLIENT_ACTIVITY_LIMIT = 4

/**
 * Trim long historical activity from the initial UI snapshot while keeping the
 * full log in the server store. Focus hydrates the full node on demand.
 */
export function slimStateForClient(
  state: ForestState,
  activityLimit = CLIENT_ACTIVITY_LIMIT,
): ForestState {
  let changed = false
  const nodes = state.nodes.map((node) => {
    if (!node.activity || node.activity.length <= activityLimit) return node
    changed = true
    return {
      ...node,
      activity: node.activity.slice(-activityLimit),
      activityTruncated: true,
    }
  })
  return changed ? { ...state, nodes } : state
}
