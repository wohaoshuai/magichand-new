import type { TaskNode } from './types'

export function waitingFor(node: TaskNode): string[] {
  return node.queueAfterId ? [node.queueAfterId, ...(node.queueAlsoAfter ?? [])] : []
}

export function barriers(ids: string[]) {
  const [queueAfterId, ...rest] = new Set(ids)
  return { queueAfterId, queueAlsoAfter: rest.length ? rest : undefined }
}

/** Rewire dependencies independently of map ancestry, including sibling branches. */
export function replaceBarrier(node: TaskNode, id: string, replacements: string[], updatedAt: string): TaskNode {
  if (!node.queueAfterId) return node
  const ids = waitingFor(node)
  if (!ids.includes(id)) return node
  return { ...node, ...barriers(ids.flatMap(key => key === id ? replacements : [key])), updatedAt }
}
