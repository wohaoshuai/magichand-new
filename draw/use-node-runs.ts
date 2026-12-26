import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ForestState, ForestStateDelta, TaskNode } from '../shared/types'
import {
  drawNodeRunFromTask,
  isDrawRunActive,
  sameDrawNodeRun,
  type DrawNodeRun,
} from './node-runs'

/**
 * One shared SSE subscription + lazy poll fallback for every /draw node RUN.
 * Keeps only tracked tasks in memory so a large Magic Hand forest never
 * re-renders or bloats the draw canvas. Bound trees additionally stream their
 * task nodes so new tree todos can be auto-filed into the bound board.
 */
export function useDrawRunTracker(trackedTaskIds: string[], boundTreeIds: string[] = []) {
  const [snapshots, setSnapshots] = useState<Record<string, DrawNodeRun>>({})
  const snapshotsRef = useRef(snapshots)
  snapshotsRef.current = snapshots
  const trackedRef = useRef<Set<string>>(new Set(trackedTaskIds))
  trackedRef.current = new Set(trackedTaskIds)
  const boundTreesRef = useRef<Set<string>>(new Set(boundTreeIds))
  boundTreesRef.current = new Set(boundTreeIds)
  const boundTreeKey = boundTreeIds.join('\n')
  const [treeNodes, setTreeNodes] = useState<Record<string, TaskNode>>({})

  const ingestNodes = useCallback((nodes: TaskNode[], includeUntracked = false) => {
    if (!Array.isArray(nodes) || nodes.length === 0) return
    setSnapshots((previous) => {
      let next: Record<string, DrawNodeRun> | null = null
      for (const node of nodes) {
        if (!node?.id) continue
        const isTracked = trackedRef.current.has(node.id)
        const known = node.id in previous
        if (!includeUntracked && !isTracked && !known) continue
        const run = drawNodeRunFromTask(node, previous[node.id])
        if (previous[node.id] && sameDrawNodeRun(previous[node.id], run)) continue
        next ??= { ...previous }
        next[node.id] = run
      }
      return next ?? previous
    })
  }, [])

  const ingestTask = useCallback(
    (node: TaskNode) => {
      ingestNodes([node], true)
    },
    [ingestNodes],
  )

  const ingestTreeNodes = useCallback((nodes: TaskNode[]) => {
    if (!Array.isArray(nodes) || nodes.length === 0) return
    if (boundTreesRef.current.size === 0) return
    setTreeNodes((previous) => {
      let next: Record<string, TaskNode> | null = null
      for (const node of nodes) {
        if (!node?.id || !boundTreesRef.current.has(node.sessionId)) continue
        // Keep the first-seen snapshot: auto filing only needs newly created
        // tasks, and run tracking owns live status updates for existing ones.
        if (node.id in previous) continue
        next ??= { ...previous }
        next[node.id] = node
      }
      return next ?? previous
    })
  }, [])

  const markRemoved = useCallback((ids: string[] | undefined) => {
    if (!Array.isArray(ids) || ids.length === 0) return
    setTreeNodes((previous) => {
      let next: Record<string, TaskNode> | null = null
      for (const id of ids) {
        if (!(id in previous)) continue
        next ??= { ...previous }
        delete next[id]
      }
      return next ?? previous
    })
    setSnapshots((previous) => {
      let next: Record<string, DrawNodeRun> | null = null
      for (const id of ids) {
        const current = previous[id]
        if (!current || !isDrawRunActive(current.status)) continue
        next ??= { ...previous }
        next[id] = {
          ...current,
          status: 'cancelled',
          detail: '任务已不存在',
          error: '任务已被删除',
          updatedAt: new Date().toISOString(),
        }
      }
      return next ?? previous
    })
  }, [])

  const applyState = useCallback(
    (state: ForestState | null | undefined) => {
      if (!state) return
      const nodes = state.nodes ?? []
      ingestNodes(nodes)
      ingestTreeNodes(nodes)
    },
    [ingestNodes, ingestTreeNodes],
  )

  useEffect(() => {
    let disposed = false
    let source: EventSource | null = null
    let lastEventAt = Date.now()
    let polling = false

    const fetchState = async () => {
      if (disposed || polling) return
      polling = true
      try {
        const response = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store' })
        if (!response.ok) return
        const state = (await response.json()) as ForestState
        if (!disposed) applyState(state)
      } catch {
        // Keep the last known snapshot; the next poll/SSE frame may recover.
      } finally {
        polling = false
      }
    }

    // Resolve any persisted task ids on first load.
    void fetchState()

    if (typeof EventSource !== 'undefined') {
      try {
        source = new EventSource('/api/events?delta=1')
        source.onopen = () => {
          lastEventAt = Date.now()
          void fetchState()
        }
        source.onerror = () => {
          // Force the watchdog to poll until EventSource reconnects.
          lastEventAt = 0
        }
        source.addEventListener('state', (event) => {
          lastEventAt = Date.now()
          try {
            const state = JSON.parse((event as MessageEvent).data) as ForestState
            if (!disposed) applyState(state)
          } catch {
            // Ignore malformed snapshots; the next frame or poll will win.
          }
        })
        source.addEventListener('delta', (event) => {
          lastEventAt = Date.now()
          try {
            const delta = JSON.parse((event as MessageEvent).data) as ForestStateDelta
            if (disposed) return
            if (delta.nodes?.length) {
              ingestNodes(delta.nodes)
              ingestTreeNodes(delta.nodes)
            }
            if (delta.removedNodeIds?.length) markRemoved(delta.removedNodeIds)
          } catch {
            // Ignore malformed deltas.
          }
        })
      } catch {
        lastEventAt = 0
      }
    }

    const watchdog = window.setInterval(() => {
      if (disposed) return
      const hasActive = Object.values(snapshotsRef.current).some((run) =>
        isDrawRunActive(run.status),
      )
      if (!hasActive) return
      if (Date.now() - lastEventAt < 4000) return
      void fetchState()
    }, 2000)

    return () => {
      disposed = true
      window.clearInterval(watchdog)
      source?.close()
    }
  }, [applyState, ingestNodes, ingestTreeNodes, markRemoved, boundTreeKey])

  const treeTasks = useMemo(() => Object.values(treeNodes), [treeNodes])

  return { snapshots, ingestTask, treeTasks }
}
