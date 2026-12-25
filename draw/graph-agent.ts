import type { CreateTaskResponse, ForestState, TaskNode } from '../shared/types'
import {
  applyGraphAgentDocument,
  buildGraphAgentPrompt,
  graphSessionTitle,
  normalizeGraphDocument,
  parseGraphAgentReply,
  type DrawBoard,
} from './boards'

export type GraphAgentStage = 'queued' | 'running'

export interface GraphAgentProgress {
  status: GraphAgentStage
  detail?: string
}

export interface GraphAgentSuccess {
  board: DrawBoard
  summary: string
  sessionId: string
}

/** User-facing failure; the composer shows this message verbatim. */
export class GraphAgentError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'GraphAgentError'
  }
}

class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

function errorMessageForStatus(status: number, serverMessage: string): string {
  if (status === 401 || status === 403) {
    return '无法访问 Magic Hand Agent API，请先在 /__gate 登录后重试。'
  }
  if (status === 503) {
    return serverMessage || 'Magic Hand Agent 当前不可用，请确认本地 DSH runtime 在线后重试。'
  }
  return serverMessage || `Magic Hand Agent API 请求失败（HTTP ${status}）。`
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-store',
      ...init,
      headers: {
        ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init?.headers ?? {}),
      },
    })
  } catch {
    throw new GraphAgentError('无法连接 Magic Hand Agent API，请确认本地服务正在运行。')
  }
  let text = ''
  try {
    text = await response.text()
  } catch {
    throw new GraphAgentError('读取 Magic Hand Agent API 响应失败。')
  }
  let data: unknown = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!response.ok) {
    const serverMessage =
      data && typeof data === 'object' && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : ''
    throw new ApiError(response.status, errorMessageForStatus(response.status, serverMessage))
  }
  if (data === null || typeof data !== 'object') {
    throw new GraphAgentError('Magic Hand Agent API 返回了无法解析的响应，请确认当前页面已登录。')
  }
  return data as T
}

async function createGraphSession(board: DrawBoard): Promise<string> {
  const reply = await fetchJson<{ session?: { id?: string } }>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ title: graphSessionTitle(board) }),
  })
  const sessionId = reply.session?.id
  if (!sessionId) throw new GraphAgentError('无法为图表创建 Magic Hand 会话。')
  return sessionId
}

const pendingSessions = new Map<string, Promise<string>>()

/**
 * Create the graph's Magic Hand tree once. Creating a new graph and sending
 * its first prompt share this pending promise, so only one tree is opened.
 */
export function ensureGraphSession(board: DrawBoard): Promise<string> {
  if (board.sessionId) return Promise.resolve(board.sessionId)
  const existing = pendingSessions.get(board.id)
  if (existing) return existing
  const pending = createGraphSession(board).finally(() => {
    if (pendingSessions.get(board.id) === pending) pendingSessions.delete(board.id)
  })
  pendingSessions.set(board.id, pending)
  return pending
}

async function createGraphTask(
  board: DrawBoard,
  prompt: string,
  onSessionCreated?: (sessionId: string) => void,
): Promise<{ node: TaskNode; sessionId: string }> {
  let sessionId = board.sessionId ?? null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      if (!sessionId) {
        sessionId = attempt === 0 ? await ensureGraphSession(board) : await createGraphSession(board)
        onSessionCreated?.(sessionId)
      }
      const reply = await fetchJson<CreateTaskResponse>('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({ prompt, mode: 'inherit', sessionId }),
      })
      const nextSessionId = reply.session?.id ?? sessionId
      if (nextSessionId !== sessionId) onSessionCreated?.(nextSessionId)
      if (!reply.node?.id) throw new GraphAgentError('Agent 任务创建失败：返回内容缺少节点信息。')
      return { node: reply.node, sessionId: nextSessionId }
    } catch (error) {
      // The graph's Magic Hand tree may have been deleted or archived; start a fresh one.
      if (
        attempt === 0 &&
        error instanceof ApiError &&
        (error.status === 404 || error.status === 409)
      ) {
        sessionId = null
        continue
      }
      if (error instanceof ApiError) throw new GraphAgentError(error.message)
      throw error
    }
  }
  throw new GraphAgentError('无法为图表创建 Magic Hand 会话。')
}

const AGENT_WAIT_TIMEOUT_MS = 180_000
const AGENT_POLL_INTERVAL_MS = 1600
const AGENT_SSE_STALL_MS = 2400

function waitForGraphTask(
  nodeId: string,
  onProgress?: (progress: GraphAgentProgress) => void,
): Promise<TaskNode> {
  return new Promise<TaskNode>((resolve, reject) => {
    let settled = false
    let eventSource: EventSource | null = null
    let pollTimer: number | null = null
    let stallTimer: number | null = null
    let timeoutTimer: number | null = null
    let lastProgressKey = ''
    let polling = false

    const cleanup = () => {
      if (eventSource) {
        eventSource.close()
        eventSource = null
      }
      if (pollTimer !== null) window.clearTimeout(pollTimer)
      if (stallTimer !== null) window.clearTimeout(stallTimer)
      if (timeoutTimer !== null) window.clearTimeout(timeoutTimer)
      pollTimer = null
      stallTimer = null
      timeoutTimer = null
    }
    const succeed = (node: TaskNode) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(node)
    }
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const reportProgress = (status: GraphAgentStage, detail?: string) => {
      const key = `${status}:${detail ?? ''}`
      if (key === lastProgressKey) return
      lastProgressKey = key
      onProgress?.({ status, ...(detail ? { detail } : {}) })
    }
    const inspect = (state: ForestState) => {
      if (settled) return
      const node = state.nodes.find((item) => item.id === nodeId)
      if (!node) return
      if (node.status === 'queued' || node.status === 'running') {
        const activity = node.activity?.[node.activity.length - 1]
        reportProgress(node.status, activity?.detail || activity?.name || '')
        return
      }
      if (node.status === 'done') {
        succeed(node)
        return
      }
      if (node.status === 'error' || node.status === 'cancelled') {
        fail(new GraphAgentError(node.error || 'Agent 未能完成图表修改，请重试。'))
      }
    }
    const pollState = async () => {
      if (settled) return
      polling = true
      try {
        const state = await fetchJson<ForestState>('/api/state')
        inspect(state)
      } catch {
        // Keep trying until the overall timeout; the server may be restarting.
      } finally {
        polling = false
      }
      if (!settled) pollTimer = window.setTimeout(() => void pollState(), AGENT_POLL_INTERVAL_MS)
    }
    const startPolling = () => {
      if (settled || polling || pollTimer !== null) return
      pollTimer = window.setTimeout(() => void pollState(), 500)
    }

    if (typeof EventSource !== 'undefined') {
      try {
        eventSource = new EventSource('/api/events')
        eventSource.addEventListener('state', (event) => {
          try {
            inspect(JSON.parse((event as MessageEvent).data) as ForestState)
          } catch {
            // Ignore a malformed snapshot; the next state event or poll will win.
          }
        })
        eventSource.onerror = () => startPolling()
      } catch {
        startPolling()
      }
    } else {
      startPolling()
    }
    stallTimer = window.setTimeout(() => startPolling(), AGENT_SSE_STALL_MS)
    timeoutTimer = window.setTimeout(() => {
      fail(new GraphAgentError('等待 Agent 编辑图表超时（3 分钟）。可以稍后重试。'))
    }, AGENT_WAIT_TIMEOUT_MS)
  })
}

/**
 * Ask the Magic Hand agent to create or edit a whole /draw graph board.
 * Each graph board owns one Magic Hand tree/session (created lazily, like
 * "New tree" in Magic Hand), and every prompt is a task in that tree.
 */
export async function modifyGraphWithAgent(
  board: DrawBoard,
  instruction: string,
  options: {
    onProgress?: (progress: GraphAgentProgress) => void
    onSessionCreated?: (sessionId: string) => void
  } = {},
): Promise<GraphAgentSuccess> {
  const trimmed = instruction.trim()
  if (!trimmed) throw new GraphAgentError('请输入想让 Agent 如何修改图表。')
  let prompt: string
  try {
    prompt = buildGraphAgentPrompt(board, trimmed)
  } catch (error) {
    throw new GraphAgentError(error instanceof Error ? error.message : String(error))
  }
  const { node, sessionId } = await createGraphTask(board, prompt, options.onSessionCreated)
  const initialStatus: GraphAgentStage = node.status === 'running' ? 'running' : 'queued'
  options.onProgress?.({ status: initialStatus })
  const finished = await waitForGraphTask(node.id, options.onProgress)
  if (finished.status !== 'done') {
    throw new GraphAgentError(finished.error || 'Agent 未能完成图表修改，请重试。')
  }
  const parsed = parseGraphAgentReply(finished.result || '')
  if (!parsed) {
    throw new GraphAgentError(
      'Agent 完成了任务，但没有返回可解析的图表 JSON（需要 fenced magic-graph 块）。请重试。',
    )
  }
  const nextDocument = normalizeGraphDocument(parsed.document, board)
  if (!nextDocument) {
    throw new GraphAgentError('Agent 返回的图表 JSON 无效（缺少 graphs 或节点/连线引用不合法），已保留原图表。')
  }
  const summary = finished.outcome || finished.summary || parsed.summary || '已更新图表'
  const nextBoard = applyGraphAgentDocument(board, nextDocument, {
    prompt: trimmed,
    summary,
  })
  return {
    board: { ...nextBoard, sessionId },
    summary,
    sessionId,
  }
}
