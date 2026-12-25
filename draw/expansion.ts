import type { ExpansionMap, ExpansionNode, NavEntry } from './types'

export const ROOT_EXPANSION_ID = 'root'
export type ExpandMode = 'single' | 'multi'
export const EXPAND_MODE_STORAGE_KEY = 'magichand.draw-expand-mode'

/**
 * Multi-leaf expansion is temporarily disabled. The multi-branch expansion
 * code stays in place so it can be re-enabled later by flipping this flag;
 * until then the app always starts in single mode and the mode toggle is hidden.
 */
export const MULTI_EXPAND_ENABLED = false

export function readInitialExpandMode(): ExpandMode {
  if (!MULTI_EXPAND_ENABLED) return 'single'
  if (typeof window === 'undefined') return 'single'
  try {
    const raw = window.localStorage.getItem(EXPAND_MODE_STORAGE_KEY)
    if (raw === 'multi' || raw === 'single') return raw
  } catch {
    // Storage may be disabled; fall back to the single-branch default.
  }
  return 'single'
}

export function persistExpandMode(mode: ExpandMode): void {
  try {
    window.localStorage.setItem(
      EXPAND_MODE_STORAGE_KEY,
      MULTI_EXPAND_ENABLED ? mode : 'single',
    )
  } catch {
    // Persistence is optional.
  }
}

/** Keep only the expansion nodes on the path to `activeId`. */
export function retainExpansionPath(
  expansions: ExpansionMap,
  activeId: string,
): ExpansionMap {
  const path = expansionPath(expansions, activeId)
  if (path.length === 0) return expansions
  const next: ExpansionMap = {}
  for (const node of path) next[node.id] = node
  return next
}

export function createRootExpansion(graphId: string, title: string): ExpansionMap {
  return {
    [ROOT_EXPANSION_ID]: {
      id: ROOT_EXPANSION_ID,
      parentId: null,
      graphId,
      depth: 1,
      title,
    },
  }
}

export function expansionPath(
  expansions: ExpansionMap,
  activeId: string,
): ExpansionNode[] {
  const path: ExpansionNode[] = []
  const seen = new Set<string>()
  let current: ExpansionNode | undefined =
    expansions[activeId] ?? expansions[ROOT_EXPANSION_ID]
  while (current && !seen.has(current.id)) {
    seen.add(current.id)
    path.push(current)
    if (current.parentId === null) break
    current = expansions[current.parentId]
  }
  if (path.length === 0) {
    const root = expansions[ROOT_EXPANSION_ID]
    return root ? [root] : []
  }
  return path.reverse()
}

export function expansionStack(
  expansions: ExpansionMap,
  activeId: string,
): NavEntry[] {
  return expansionPath(expansions, activeId).map((node) => ({
    graphId: node.graphId,
    anchorNodeId: node.anchorNodeId,
  }))
}

export function childExpansionId(parentId: string, anchorNodeId: string): string {
  return `${parentId}/${anchorNodeId}`
}

export function findChildExpansion(
  expansions: ExpansionMap,
  parentId: string,
  anchorNodeId: string,
): ExpansionNode | undefined {
  const id = childExpansionId(parentId, anchorNodeId)
  const direct = expansions[id]
  if (direct && direct.parentId === parentId && direct.anchorNodeId === anchorNodeId) {
    return direct
  }
  return Object.values(expansions).find(
    (node) => node.parentId === parentId && node.anchorNodeId === anchorNodeId,
  )
}

export function addChildExpansion(
  expansions: ExpansionMap,
  parent: ExpansionNode,
  anchorNodeId: string,
  graphId: string,
  title: string,
): { expansions: ExpansionMap; child: ExpansionNode; added: boolean } {
  const existing = findChildExpansion(expansions, parent.id, anchorNodeId)
  if (existing) return { expansions, child: existing, added: false }
  const child: ExpansionNode = {
    id: childExpansionId(parent.id, anchorNodeId),
    parentId: parent.id,
    graphId,
    anchorNodeId,
    depth: parent.depth + 1,
    title,
  }
  return {
    expansions: { ...expansions, [child.id]: child },
    child,
    added: true,
  }
}

export function collapseExpansion(
  expansions: ExpansionMap,
  nodeId: string,
): { expansions: ExpansionMap; removed: Set<string> } {
  const removed = new Set<string>()
  if (nodeId === ROOT_EXPANSION_ID || !expansions[nodeId]) {
    return { expansions, removed }
  }
  const queue = [nodeId]
  while (queue.length > 0) {
    const id = queue.pop()!
    if (removed.has(id) || !expansions[id]) continue
    removed.add(id)
    for (const node of Object.values(expansions)) {
      if (node.parentId === id) queue.push(node.id)
    }
  }
  if (removed.size === 0) return { expansions, removed }
  const next: ExpansionMap = {}
  for (const [id, node] of Object.entries(expansions)) {
    if (!removed.has(id)) next[id] = node
  }
  return { expansions: next, removed }
}

export function expandedAnchorIdsByPanel(
  expansions: ExpansionMap,
): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>()
  for (const node of Object.values(expansions)) {
    if (!node.parentId || !node.anchorNodeId) continue
    let set = map.get(node.parentId)
    if (!set) {
      set = new Set<string>()
      map.set(node.parentId, set)
    }
    set.add(node.anchorNodeId)
  }
  return map
}
