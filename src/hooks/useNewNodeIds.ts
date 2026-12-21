import { useMemo, useRef } from 'react'
import { createNewNodeTracker, type NewNodeTracker, type NodeIdentity } from '../lib/new-nodes'

/**
 * Returns the IDs of nodes that appeared after this layer first rendered, so
 * newly created nodes can enter faster than the tree's initial bloom.
 */
export function useNewNodeIds(nodes: readonly NodeIdentity[]): ReadonlySet<string> {
  const trackerRef = useRef<NewNodeTracker | null>(null)
  if (trackerRef.current === null) trackerRef.current = createNewNodeTracker()
  const tracker = trackerRef.current
  return useMemo(() => tracker.update(nodes), [tracker, nodes])
}
