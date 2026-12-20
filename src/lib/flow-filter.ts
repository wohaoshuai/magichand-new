import type { TaskNode } from '../../shared/types'
import { hasUnreadResult } from './read-state'

export const FLOW_FILTER_STORAGE_KEY = 'magichand:flow-filter'
export const FLOW_FILTER_ON_VALUE = 'active-new'

/** Tasks currently in flight: running or waiting to run. */
export function isActiveFlowNode(node: TaskNode): boolean {
  return node.status === 'running' || node.status === 'queued'
}

/**
 * A freshly finished result the human has not opened yet. This uses the same
 * NEW marker as the cards, so "new" means the exact badge people already see.
 */
export function isNewFlowNode(node: TaskNode): boolean {
  return hasUnreadResult(node)
}

export function isActiveOrNewFlowNode(node: TaskNode): boolean {
  return isActiveFlowNode(node) || isNewFlowNode(node)
}

export function filterActiveAndNewNodes<T extends TaskNode>(nodes: readonly T[]): T[] {
  return nodes.filter(isActiveOrNewFlowNode)
}

export function readFlowFilter(value: string | null): boolean {
  return value === FLOW_FILTER_ON_VALUE
}
