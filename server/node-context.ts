import type { ForestState, SessionRecord, TaskNode } from '../shared/types'
import { readContextCommand } from './context-command'
import { boardPathFor, type BoardChatMap } from './tree-board'

export interface NodeContextChat {
  dshSessionId: string
  id: string
  title?: string
  turnId?: string
}

export interface NodeContextPayload {
  node: TaskNode
  session: Pick<SessionRecord, 'id' | 'title' | 'dshSessionId'> | null
  chat: NodeContextChat | null
  boardPath: string
  contextCommand: string
}

export function buildNodeContext(input: {
  state: Pick<ForestState, 'sessions' | 'nodes'>
  nodeId: string
  storeDir: string
  helperPath: string
  chats?: BoardChatMap
}): NodeContextPayload | null {
  const node = input.state.nodes.find((item) => item.id === input.nodeId)
  if (!node) return null
  const session = input.state.sessions.find((item) => item.id === node.sessionId) ?? null
  const chats = input.chats ?? {}
  const chatEntry = node.execDshSessionId ? chats[node.execDshSessionId] : undefined
  return {
    node,
    session: session
      ? { id: session.id, title: session.title, dshSessionId: session.dshSessionId }
      : null,
    chat:
      node.execDshSessionId && chatEntry?.id
        ? { dshSessionId: node.execDshSessionId, id: chatEntry.id, title: chatEntry.title, turnId: chatEntry.turnId }
        : null,
    boardPath: boardPathFor(input.storeDir, node.sessionId),
    contextCommand: readContextCommand(input.storeDir, input.helperPath, node.id),
  }
}
