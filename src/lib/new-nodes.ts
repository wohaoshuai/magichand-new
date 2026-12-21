export interface NodeIdentity {
  id: string
  createdAt?: string
}

export interface NewNodeTrackerOptions {
  /** Clock used at mount; injectable for tests. */
  now?: number
  /** A node created this close to mount is entering because it was just added. */
  freshWithinMs?: number
}

export const NEW_NODE_ENTRANCE_WINDOW_MS = 3000

export interface NewNodeTracker {
  /** IDs present in the first snapshot (never treated as newly added). */
  initialIds: Set<string>
  /** IDs first seen in later snapshots, plus initial nodes created right before mount. */
  addedIds: Set<string>
  /** Feed the current node list and return all IDs that should enter quickly. */
  update(nodes: readonly NodeIdentity[]): ReadonlySet<string>
}

/**
 * Distinguishes nodes that appear later (a new task, note, thought or child)
 * from the tree that was already on screen when a layer mounted. Later nodes
 * can use a faster entrance while the initial tree keeps its bloom cadence.
 *
 * A node created moments before mount also counts: creating a node in a new
 * tree switches layers, and the fresh layer already contains that node in its
 * first snapshot.
 */
export function createNewNodeTracker(options: NewNodeTrackerOptions = {}): NewNodeTracker {
  const mountedAt = options.now ?? Date.now()
  const freshWithinMs = options.freshWithinMs ?? NEW_NODE_ENTRANCE_WINDOW_MS
  const initialIds = new Set<string>()
  const addedIds = new Set<string>()
  let initialised = false
  return {
    initialIds,
    addedIds,
    update(nodes) {
      if (!initialised) {
        initialised = true
        for (const node of nodes) {
          initialIds.add(node.id)
          const createdAt = node.createdAt ? Date.parse(node.createdAt) : Number.NaN
          if (Number.isFinite(createdAt) && mountedAt - createdAt <= freshWithinMs) {
            addedIds.add(node.id)
          }
        }
        return addedIds
      }
      for (const node of nodes) {
        if (!initialIds.has(node.id)) addedIds.add(node.id)
      }
      return addedIds
    },
  }
}
