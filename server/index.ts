import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express, { type NextFunction, type Request, type Response } from 'express'
import type {
  ApprovalRequest,
  CreateNodeResponse,
  CreateNoteResponse,
  CreateSessionResponse,
  CreateTaskResponse,
  DeleteNodeResponse,
  NodeCreateMode,
  RuntimeInfo,
  SessionRecord,
  SessionUpdateResponse,
  TaskActivity,
  TaskNode,
  TodoItem,
  UpdateNodeResponse,
} from '../shared/types'
import { clip } from '../shared/title'
import { AccessGate, parsePublicOrigins } from './access'
import { DshBridge } from './dsh-bridge'
import {
  MAX_ACTIVITY_ITEMS,
  attachToolResult,
  conciseReasoning,
  countToolCallBlocks,
  decideTurnEvent,
  extractReasoning,
  extractText,
  resolveToolReason,
  summarizeToolResult,
  toolResultCallId,
} from './dsh-events'
import { PasswordService } from './password'
import { DemoRuntime } from './demo-runtime'
import { seedDemoForest } from './demo-seed'
import { planExecution } from './dispatch-plan'
import {
  defaultFileRoots,
  fileKindFor,
  rawContentType,
  readFilePreview,
  readCsvTablePage,
  resolveWorkspaceFile,
} from './files'
import { parseMapResult } from './map-protocol'
import { connectIntegration, type HistoricalTurnCost } from './integration'
import { contextPolicy } from './context-policy'
import { MAX_REFERENCE_BYTES, referencesDir, sanitizeReferences, saveReference } from './references'
import { SseBroadcaster, SseDeltaBroadcaster } from './sse-broadcast'
import { slimStateForClient } from './client-state'
import { defaultContextHelper, readContextCommand } from './context-command'
import { buildNodeContext } from './node-context'
import { registerBoardStoreRoutes } from './board-routes'
import { BOARD_EVENT_CHANNELS, type BoardStoreKind } from '../shared/board-events'
import {
  buildRuntime,
  isSupervisorManaged,
  launchRestartHelper,
} from './runtime-restart'
import { buildNodePrompt } from './tree-context'
import { boardPathFor, writeTreeBoards, writeTreeBoardsAsync } from './tree-board'
import { ForestStore, HttpError } from './store'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
/** Workspace helper agents can run to read one node's full context on demand. */
const CONTEXT_HELPER = defaultContextHelper(ROOT)
try {
  // Optional local overrides. Existing shell variables win, matching Node's
  // --env-file semantics; an absent file is not an error.
  process.loadEnvFile(path.join(ROOT, '.env'))
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
    console.warn('[magichand] could not load .env:', error)
  }
}
const PORT = Number(process.env.PORT ?? 4318)
const HOST = process.env.MAGICHAND_HOST ?? '127.0.0.1'
const MODE_ENV = (process.env.MAGICHAND_MODE ?? 'auto').toLowerCase() as 'auto' | 'live' | 'demo'
const STORE_DIR = process.env.MAGICHAND_STORE_DIR
  ? path.resolve(process.env.MAGICHAND_STORE_DIR)
  : path.join(ROOT, '.magichand')
const AUTH_FILE = process.env.MAGICHAND_AUTH_FILE
  ? path.resolve(process.env.MAGICHAND_AUTH_FILE)
  : path.join(ROOT, '.magichand', 'auth.json')

const PROVIDER = process.env.MAGICHAND_PROVIDER ?? 'deepseek-official'
const MODEL = process.env.MAGICHAND_MODEL ?? 'deepseek-flash'
const EFFORT = process.env.MAGICHAND_EFFORT ?? 'high'
const WORKDIR = path.resolve(process.env.MAGICHAND_WORKDIR ?? process.cwd())
const DEBUG_DSH = process.env.MAGICHAND_DEBUG_DSH === '1'
// Keep parallel forks bounded per tree; extra queued tasks wait for a free
// slot instead of opening another fork session for every request.
const MAX_FORK_SESSIONS = (() => {
  const raw = Number.parseInt(process.env.MAGICHAND_MAX_FORK_SESSIONS ?? '3', 10)
  return Number.isFinite(raw) && raw >= 0 ? raw : 3
})()
// Keep each executor chat small enough that prompt-cache misses stay cheap.
// 0 / invalid disables a limit. Over-budget chats are replaced by a fresh
// compact session (not a native fork of the huge transcript).
const MAX_SESSION_CONTEXT_TOKENS = (() => {
  const raw = Number.parseInt(process.env.MAGICHAND_MAX_SESSION_CONTEXT_TOKENS ?? '120000', 10)
  return Number.isFinite(raw) && raw > 0 ? raw : Number.POSITIVE_INFINITY
})()
// A large chat that has been idle beyond the provider cache window costs a
// full cache miss/upload on its next turn; rotate it proactively.
const SESSION_COLD_IDLE_MS = (() => {
  const raw = Number.parseInt(process.env.MAGICHAND_SESSION_COLD_IDLE_MS ?? '3600000', 10)
  return Number.isFinite(raw) && raw > 0 ? raw : Number.POSITIVE_INFINITY
})()
const SESSION_COLD_MIN_TOKENS = (() => {
  const raw = Number.parseInt(process.env.MAGICHAND_SESSION_COLD_MIN_TOKENS ?? '40000', 10)
  return Number.isFinite(raw) && raw > 0 ? raw : 40000
})()

let accessGate: AccessGate
let store: ForestStore
const sseClients = new SseBroadcaster(
  () => `event: state\ndata: ${JSON.stringify(slimStateForClient(store.state))}\n\n`,
)
const deltaSseClients = new SseDeltaBroadcaster(() => store.state)
let integration: Awaited<ReturnType<typeof connectIntegration>>
let bridge: DshBridge | null = null
let demo: DemoRuntime | null = null
const activeByDshSession = new Map<string, string>()
const conflictCandidates = new Map<string, Set<string>>()
/**
 * Sessions whose active node's own prompt turn has started (its real
 * `user/message` was seen). Events before this belong to earlier background
 * notification turns and must not be attributed to the queued node.
 */
const armedDshSessions = new Set<string>()
/** Latest DSH reasoning text per active session, attached as `why` to its tool calls. */
const latestReasoningBySession = new Map<string, string>()
let localActivitySeq = 0

function localActivityId(prefix: string): string {
  localActivitySeq += 1
  return `${prefix}-${Date.now()}-${localActivitySeq}`
}
/**
 * DSH sessions whose task was stopped locally while the SDK turn was still in
 * flight. The SDK profile cannot abort a single turn, so these sessions stay
 * marked busy. Retain ownership solely to attribute a late cost, never output.
 */
const detachedDshSessions = new Map<string, string>()
// Held from RPC admission through actual turn end, including locally stopped turns.
const publishingBySession = new Map<string, string>()

function finishDetached(sessionId: string): void {
  armedDshSessions.delete(sessionId)
  latestReasoningBySession.delete(sessionId)
  detachedDshSessions.delete(sessionId)
  publishingBySession.delete(sessionId)
  scheduleQueuePump()
}
const unavailableDshSessions = new Set<string>()
const dispatchingNodes = new Set<string>()
let queuePumpScheduled = false
let shuttingDown = false
let restartRequested = false
/** Set in main(); builds/restarts the server after the HTTP response is sent. */
let restartRuntime: (() => void) | null = null

function runtimeBase(mode: RuntimeInfo['mode'], label: string, error: string | null = null): RuntimeInfo {
  return {
    mode,
    supportsQueue: true,
    status: 'ready',
    label,
    error,
    provider: PROVIDER,
    model: MODEL,
    cwd: WORKDIR,
    pendingApprovals: [],
  }
}

function cleanError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return clip(message, 400)
}

let boardSyncTimer: NodeJS.Timeout | null = null
let boardSyncRunning = false
let boardSyncDirty = false
let boardExtrasKey = ''
const boardSessionCache = new Map<
  string,
  { sessionKey: string; nodes: TaskNode[] }
>()

function boardSessionKey(session: SessionRecord): string {
  return `${session.title}\u0001${session.dshSessionId}\u0001${session.updatedAt}\u0001${session.archivedAt ?? ''}`
}

function currentBoardExtras(): Record<string, unknown> {
  return {
    ...integration?.snapshot?.(),
    helperPath: CONTEXT_HELPER,
  }
}

function rememberBoardSession(session: SessionRecord, nodes: TaskNode[]): void {
  if (session.archivedAt) {
    boardSessionCache.delete(session.id)
    return
  }
  boardSessionCache.set(session.id, {
    sessionKey: boardSessionKey(session),
    nodes: [...nodes],
  })
}

function rememberBoardSessions(sessions: SessionRecord[], nodes: TaskNode[]): void {
  for (const session of sessions) {
    if (session.archivedAt) continue
    rememberBoardSession(
      session,
      nodes.filter((node) => node.sessionId === session.id),
    )
  }
}

/** Sessions whose rendered board content changed since the last write. */
function dirtyBoardSessions(extrasKey: string): SessionRecord[] {
  if (!store) return []
  const currentIds = new Set(store.state.sessions.map((session) => session.id))
  for (const id of boardSessionCache.keys()) {
    if (!currentIds.has(id)) boardSessionCache.delete(id)
  }
  const allDirty = extrasKey !== boardExtrasKey
  if (allDirty) boardExtrasKey = extrasKey
  const dirty: SessionRecord[] = []
  for (const session of store.state.sessions) {
    if (session.archivedAt) {
      boardSessionCache.delete(session.id)
      continue
    }
    const nodes = store.sessionsFor(session.id)
    const cached = boardSessionCache.get(session.id)
    const sessionKey = boardSessionKey(session)
    const unchanged =
      !allDirty &&
      cached !== undefined &&
      cached.sessionKey === sessionKey &&
      cached.nodes.length === nodes.length &&
      nodes.every((node, index) => node === cached.nodes[index])
    if (!unchanged) dirty.push(session)
  }
  return dirty
}

async function flushBoardSync(): Promise<void> {
  if (!store || boardSyncRunning) return
  const extras = currentBoardExtras()
  const dirty = dirtyBoardSessions(JSON.stringify(extras))
  if (dirty.length === 0) return
  boardSyncRunning = true
  try {
    await writeTreeBoardsAsync(
      STORE_DIR,
      dirty,
      store.state.nodes,
      extras,
      rememberBoardSession,
    )
  } finally {
    boardSyncRunning = false
    if (boardSyncDirty) {
      boardSyncDirty = false
      scheduleBoardSync()
    }
  }
}

/** Refresh shared tree boards after state changes: throttled, async and only dirty trees. */
function scheduleBoardSync(): void {
  boardSyncDirty = true
  if (boardSyncTimer || boardSyncRunning) return
  boardSyncTimer = setTimeout(() => {
    boardSyncTimer = null
    boardSyncDirty = false
    void flushBoardSync()
  }, 500)
  boardSyncTimer.unref?.()
}

function broadcast(): void {
  sseClients.schedule()
  deltaSseClients.schedule()
  scheduleBoardSync()
  scheduleQueuePump()
}

function addSseClient(response: Response): void {
  sseClients.add(response)
}

function scheduleQueuePump(): void {
  if (queuePumpScheduled) return
  queuePumpScheduled = true
  setTimeout(() => {
    queuePumpScheduled = false
    pumpQueuedNodes()
  }, 120)
}

/**
 * Dispatch ready nodes only. Explicit Queue dependencies survive restarts
 * and are released by the store on success. If the inherited DSH session is
 * busy, dispatchLive forks a new inherited session instead of waiting.
 */
function pumpQueuedNodes(): void {
  if (!store || shuttingDown) return
  if (bridge && !bridge.isReady) return
  if (!bridge && !demo) return
  for (const session of store.state.sessions) {
    if (session.archivedAt) continue
    const nodes = store.sessionsFor(session.id)
    for (const node of nodes) {
      const kind = node.kind ?? 'task'
      if (kind === 'thought' || kind === 'artifact') continue
      if (node.status !== 'queued' || node.queueAfterId) continue
      if (dispatchingNodes.has(node.id) || [...detachedDshSessions.values()].includes(node.id)) continue
      const work = node.conflictQueue?.publishWork
      if (work && [...publishingBySession.values()].includes(work)) continue
      dispatchNode(node, session)
    }
  }
}

function completeWithResult(node: TaskNode, raw: string, finishReason: string): void {
  const parsed = parseMapResult(raw ?? '')
  if (parsed.waitFor) {
    store.deferConflict(node.id, parsed.waitFor, conflictCandidates.get(node.id) ?? new Set(),
      parsed.outcome || parsed.text || 'Concurrent edits',
      { checkpoint: parsed.text, publishWork: parsed.publishWork })
    return // Not a completed result: no artifacts, expansions or dependent releases.
  }
  const result =
    parsed.text ||
    parsed.outcome ||
    (parsed.artifacts.length > 0
      ? 'The agent produced a result node.'
      : 'The agent completed without returning text.')
  store.updateNode(node.id, {
    status: 'done',
    finishReason,
    result,
    error: null,
    resultReadAt: null,
    resumeRequested: undefined,
    resumeReason: undefined,
    ...(parsed.intent ? { summary: parsed.intent } : {}),
    ...(parsed.outcome ? { outcome: parsed.outcome } : {}),
  })
  if (parsed.artifacts.length > 0) store.addArtifacts(node.id, parsed.artifacts)
  if (integration?.resolveWork && result.includes('<interaction-json>')) {
    void store.recoverWorkLinks(integration.resolveWork, node.id)
  }
  if (parsed.notes?.length) store.addPrintedNotes(node.id, parsed.notes)
  if (parsed.expansions && parsed.expansions.length > 0) {
    store.applyTreeExpansions(parsed.expansions)
  }
}

function normalizeTodos(input: unknown): TodoItem[] {
  if (!Array.isArray(input)) return []
  return input
    .filter((item) => item && typeof item === 'object')
    .map((item) => {
      const entry = item as Record<string, unknown>
      const status: TodoItem['status'] =
        entry.status === 'completed' || entry.status === 'in_progress' ? entry.status : 'pending'
      return {
        content: String(entry.content ?? '').trim(),
        status,
      }
    })
    .filter((item) => item.content)
}

function describeCall(rawArguments: string): string {
  try {
    const args = JSON.parse(rawArguments) as Record<string, unknown>
    const candidate =
      (typeof args.command === 'string' && args.command) ||
      (typeof args.path === 'string' && args.path) ||
      (typeof args.file_path === 'string' && args.file_path) ||
      (typeof args.query === 'string' && args.query) ||
      ''
    if (candidate) return clip(candidate, 120)
  } catch {
    // Keep the raw call when arguments are not JSON.
  }
  return clip(rawArguments ?? '', 120)
}

function toolActivity(callId: string, name: string, detail: string, reason?: string): TaskActivity {
  return {
    id: callId || `call-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    kind: 'tool',
    name,
    detail,
    ...(reason ? { reason } : {}),
    at: new Date().toISOString(),
  }
}

function activeNode(sessionId: string): TaskNode | undefined {
  const nodeId = activeByDshSession.get(sessionId)
  if (!nodeId) return undefined
  return store.nodeById(nodeId)
}

function finishActive(sessionId: string, nodeId: string): void {
  if (activeByDshSession.get(sessionId) === nodeId) {
    activeByDshSession.delete(sessionId)
    if (!detachedDshSessions.has(sessionId)) publishingBySession.delete(sessionId)
    conflictCandidates.delete(nodeId)
    if (!detachedDshSessions.has(sessionId)) armedDshSessions.delete(sessionId)
    latestReasoningBySession.delete(sessionId)
  }
}

function markActiveNode(sessionId: string, nodeId: string): void {
  // A new prompt has not started its own turn yet.
  armedDshSessions.delete(sessionId)
  activeByDshSession.set(sessionId, nodeId)
}

function handleTurnEnd(sessionId: string, node: TaskNode, reason: any): void {
  const kind = String(reason?.kind ?? 'error')
  const current = store.nodeById(node.id) ?? node
  if (kind === 'completed' || kind === 'max-tokens') {
    completeWithResult(current, current.result, kind)
  } else if (kind === 'aborted') {
    store.updateNode(node.id, {
      status: 'cancelled',
      finishReason: 'aborted',
      error: `Task aborted (${String(reason?.reason?.kind ?? 'cancelled')}).`,
      resumeRequested: undefined,
      resumeReason: undefined,
    })
  } else {
    const message =
      reason?.error?.message ??
      (kind === 'blocked'
        ? 'The turn was blocked by the runtime policy.'
        : `The turn ended with ${kind}.`)
    store.updateNode(node.id, {
      status: 'error',
      finishReason: kind,
      error: clip(String(message), 600),
      resumeRequested: undefined,
      resumeReason: undefined,
    })
  }
  finishActive(sessionId, node.id)
}

function handleDshEvent(sessionId: string, event: any): void {
  const type = String(event?.type ?? '')
  const detachedId = detachedDshSessions.get(sessionId)
  if (detachedId) {
    if (!armedDshSessions.has(sessionId)) {
      const decision = decideTurnEvent(event, { armed: false })
      if (decision === 'arm') armedDshSessions.add(sessionId)
      return
    }
    if (decideTurnEvent(event, { armed: true }) === 'end') {
      finishDetached(sessionId)
      store.recordTurnCost(detachedId, event.data?.cost)
    }
    return
  }
  const node = activeNode(sessionId)
  if (!node) return
  // A stopped task stays cancelled even if an in-flight run emits late events.
  if (node.status !== 'queued' && node.status !== 'running') {
    if (type === 'turn/end') finishActive(sessionId, node.id)
    return
  }
  const data = event?.data ?? {}
  const markRunning = () => {
    if (node.status === 'queued') {
      const now = new Date().toISOString()
      store.updateNode(node.id, {
        status: 'running',
        startedAt: node.startedAt ?? now,
        lastResponseAt: node.lastResponseAt ?? node.startedAt ?? now,
      })
    }
  }
  if (!armedDshSessions.has(sessionId)) {
    const decision = decideTurnEvent(event, {
      armed: false,
      expectedMessageId: node.dshMessageId,
    })
    if (decision !== 'arm') return
    armedDshSessions.add(sessionId)
    markRunning()
    latestReasoningBySession.delete(sessionId)
    const current = store.nodeById(node.id)
    if (current && !current.dshMessageId && typeof data?.id === 'string' && data.id) {
      store.updateNode(node.id, { dshMessageId: data.id })
    }
    return
  }
  if (decideTurnEvent(event, { armed: true, expectedMessageId: node.dshMessageId }) === 'ignore') {
    return
  }

  switch (type) {
    case 'turn/start': {
      markRunning()
      latestReasoningBySession.delete(sessionId)
      break
    }
    case 'user/message': {
      if (data?.source?.kind === 'user') markRunning()
      break
    }
    case 'assistant/message': {
      markRunning()
      const content = data?.message?.content
      const text = extractText(content).trim()
      const reasoning = extractReasoning(content)
      const toolCalls = countToolCallBlocks(content)
      const now = new Date().toISOString()
      // reasoning is the native DSH source of `why` for the tool calls in this
      // step; clear it when a step has no reasoning so stale thoughts are not
      // attributed to later calls.
      latestReasoningBySession.set(
        sessionId,
        reasoning ? conciseReasoning(reasoning) : '',
      )
      const current = store.nodeById(node.id)
      const entries: TaskActivity[] = []
      if (text) {
        entries.push({
          id: localActivityId('response'),
          kind: 'step',
          name: 'assistant/message',
          detail: clip(text, 220),
          ...(reasoning ? { reason: conciseReasoning(reasoning) } : {}),
          at: now,
        })
      } else if (reasoning && toolCalls === 0) {
        // A reasoning-only step with no tool call still deserves a visible row.
        entries.push({
          id: localActivityId('reasoning'),
          kind: 'step',
          name: 'reasoning',
          detail: conciseReasoning(reasoning),
          reason: conciseReasoning(reasoning),
          at: now,
        })
      }
      if (text || reasoning) {
        store.updateNode(node.id, {
          ...(text ? { result: text } : {}),
          ...(entries.length > 0
            ? {
                activity: [...(current?.activity ?? []), ...entries].slice(
                  -MAX_ACTIVITY_ITEMS,
                ),
              }
            : {}),
          lastResponseAt: now,
        })
      }
      break
    }
    case 'tool/call': {
      markRunning()
      const name = String(data?.name ?? 'tool')
      const current = store.nodeById(node.id)
      const activeTodo = current?.todos.find((todo) => todo.status === 'in_progress')?.content
      const reason = resolveToolReason(
        data?.reason,
        latestReasoningBySession.get(sessionId),
        activeTodo,
      )
      const entry = toolActivity(
        String(data?.callId ?? ''),
        name,
        describeCall(String(data?.arguments ?? '')),
        reason || undefined,
      )
      store.updateNode(node.id, {
        activity: [...(current?.activity ?? []), entry].slice(-MAX_ACTIVITY_ITEMS),
        lastResponseAt: entry.at,
      })
      break
    }
    case 'tool/result': {
      markRunning()
      const current = store.nodeById(node.id)
      if (!current) break
      const callId = toolResultCallId(data)
      const summary = summarizeToolResult(data)
      const nextActivity = attachToolResult(
        current.activity,
        callId,
        summary.output,
        summary.failed,
      )
      store.updateNode(node.id, {
        ...(nextActivity ? { activity: nextActivity } : {}),
        lastResponseAt: new Date().toISOString(),
      })
      break
    }
    case 'todo/write': {
      const todos = normalizeTodos(data?.todos)
      store.updateNode(node.id, { todos, lastResponseAt: new Date().toISOString() })
      break
    }
    case 'turn/end': {
      store.recordTurnCost(node.id, data.cost)
      handleTurnEnd(sessionId, store.nodeById(node.id) ?? node, data?.reason)
      break
    }
    case 'session/title': {
      // The DSH title is useful context but the local first-prompt title is
      // intentionally left alone so a session keeps a stable visual label.
      break
    }
    default:
      break
  }
}

function handleRuntimeNotification(method: string, params: Record<string, any>): void {
  if (!bridge) return
  try {
    if (method === 'session.event') {
      handleDshEvent(String(params.sessionId ?? ''), params.event)
    } else if (method === 'session.status') {
      const sessionId = String(params.sessionId ?? '')
      if (detachedDshSessions.has(sessionId)) {
        if (params.status === 'idle') finishDetached(sessionId)
        return
      }
      const node = activeNode(sessionId)
      if (!node) return
      // A background notice turn can flip the session status between turns
      // before the queued prompt starts; only trust status for our own turn.
      if (!armedDshSessions.has(sessionId)) return
      if (params.status === 'running') {
        if (node.status === 'queued') {
          const now = new Date().toISOString()
          store.updateNode(node.id, {
            status: 'running',
            startedAt: node.startedAt ?? now,
            lastResponseAt: node.lastResponseAt ?? node.startedAt ?? now,
          })
        }
      } else if (params.status === 'idle' && node.status === 'running') {
        const current = store.nodeById(node.id) ?? node
        if (current.result.trim()) {
          completeWithResult(current, current.result, 'completed')
        } else {
          store.updateNode(node.id, {
            status: 'error',
            finishReason: 'idle',
            error: 'The DSH session became idle before producing a response.',
            resumeRequested: undefined,
            resumeReason: undefined,
          })
        }
        finishActive(sessionId, node.id)
      }
    }
  } catch (error) {
    console.error('[magichand] DSH notification handling failed:', error)
  }
}

function dispatchNode(node: TaskNode, session: SessionRecord): void {
  if (dispatchingNodes.has(node.id) || shuttingDown) return
  dispatchingNodes.add(node.id)
  if (store.state.runtime.mode === 'demo') {
    try {
      dispatchDemo(node)
    } catch (error) {
      store.setTaskError(node.id, cleanError(error))
      console.error('[magichand] task dispatch failed:', error)
    } finally {
      dispatchingNodes.delete(node.id)
    }
    return
  }
  try {
    dispatchLive(node, session)
  } catch (error) {
    // Adapter parameter construction may throw before the prompt promise exists.
    for (const [sessionId, activeId] of activeByDshSession) {
      if (activeId === node.id) finishActive(sessionId, node.id)
    }
    dispatchingNodes.delete(node.id)
    store.setTaskError(node.id, cleanError(error))
    console.error('[magichand] task dispatch failed:', error)
  }
}

function dispatchLive(node: TaskNode, session: SessionRecord): void {
  if (!bridge?.isReady) {
    dispatchingNodes.delete(node.id)
    store.setTaskError(node.id, 'The local DSH runtime is not connected.')
    return
  }
  const resuming = node.resumeRequested === true
  const sessionNodes = store.sessionsFor(session.id)
  const snapshot = integration?.snapshot?.()
  const policy = contextPolicy(integration, snapshot, store.state.runtime, MAX_SESSION_CONTEXT_TOKENS)
  const plan = planExecution({
    node,
    session,
    sessionNodes,
    busyDshSessionIds: new Set([...activeByDshSession.keys(), ...detachedDshSessions.keys()]),
    unavailableDshSessionIds: unavailableDshSessions,
    maxForkSessions: MAX_FORK_SESSIONS,
    target: policy.target,
    sessionContext: policy.sessionContext,
    maxContextTokens: policy.maxContextTokens,
    coldSessionIdleMs: policy.rotate ? SESSION_COLD_IDLE_MS : Infinity,
    coldSessionMinTokens: SESSION_COLD_MIN_TOKENS,
  })
  if (plan.queued) {
    // Every parallel slot in this tree is busy. Leave the node queued; a
    // finishing turn triggers scheduleQueuePump() and it will be retried
    // against the newly idle session instead of opening another fork.
    dispatchingNodes.delete(node.id)
    return
  }
  // Snapshot only once a slot is available, not at queue time or on a later UI read.
  const { model, provider } = store.state.runtime
  const updated = store.updateNode(node.id, {
    execDshSessionId: plan.dshSessionId,
    execModel: policy.target?.model,
    execBadge: integration?.modelBadge?.(model),
    forked: plan.forked,
  })
  const reusedInterruptedSession =
    resuming && Boolean(node.execDshSessionId) && plan.dshSessionId === node.execDshSessionId
  // Native DSH keeps its existing seeded-fork protocol; adapters can also
  // deliver a bounded handoff on returns to either a fork or the main chat.
  const seededForkSession =
    plan.forked &&
    !plan.poolReused &&
    sessionNodes.some(
      (item) => item.id !== node.id && item.execDshSessionId === plan.dshSessionId,
    )
  // Make sure the shared board exists before the agent is pointed at it.
  writeTreeBoards(STORE_DIR, [session], store.state.nodes, {
    ...snapshot,
    helperPath: CONTEXT_HELPER,
  })
  // Include in-flight prompt RPCs but never later submissions or waiting dependents.
  const admitted = new Set(activeByDshSession.values())
  const concurrent = plan.activeNodes.filter(item => admitted.has(item.id))
  rememberBoardSession(
    session,
    store.state.nodes.filter((item) => item.sessionId === session.id),
  )
  const prompt = buildNodePrompt(updated, session, sessionNodes, {
    forked: plan.forked,
    sessionSeeded: seededForkSession,
    poolReused: plan.poolReused,
    activeNodes: concurrent,
    resume: resuming,
    reusedSession: resuming ? reusedInterruptedSession : undefined,
    boardPath: boardPathFor(STORE_DIR, session.id),
    contextCommand: readContextCommand(STORE_DIR, CONTEXT_HELPER),
    compactReset: plan.compactReset,
    syncSessionId: policy.incrementalSync ? plan.dshSessionId : undefined,
  })
  const existingSession =
    plan.dshSessionId === session.dshSessionId ||
    sessionNodes.some(
      (item) => item.id !== node.id && item.execDshSessionId === plan.dshSessionId,
    )
  // A compact reset opens a fresh chat on purpose; do not copy the oversized
  // transcript through a native turn fork.
  const forkFromSessionId =
    !policy.nativeFork || plan.compactReset || existingSession ? undefined : plan.preferredDshSessionId
  conflictCandidates.set(node.id, new Set(concurrent.map(item => item.id)))
  if (node.conflictQueue?.publishWork) publishingBySession.set(plan.dshSessionId, node.conflictQueue.publishWork)
  markActiveNode(plan.dshSessionId, node.id)
  bridge
    .prompt(plan.dshSessionId, prompt, integration?.promptParams?.({ forkFromSessionId, model, provider }))
    .then((receipt) => {
      // Stop may have detached this run while the prompt RPC was in flight.
      if (activeByDshSession.get(plan.dshSessionId) !== node.id) return
      const current = store.nodeById(node.id)
      if (!current) return
      if (current.status === 'queued') {
        const now = new Date().toISOString()
        store.updateNode(node.id, {
          status: 'running',
          startedAt: current.startedAt ?? now,
          lastResponseAt: current.lastResponseAt ?? current.startedAt ?? now,
          dshMessageId: receipt.messageId,
          resumeRequested: undefined,
          resumeReason: undefined,
        })
      } else if (current.status === 'running') {
        store.updateNode(node.id, {
          dshMessageId: receipt.messageId,
          resumeRequested: undefined,
          resumeReason: undefined,
        })
      }
    })
    .catch((error) => {
      // A detached session never started a turn if the prompt itself failed.
      if (detachedDshSessions.has(plan.dshSessionId)) {
        finishDetached(plan.dshSessionId)
        return
      }
      if (activeByDshSession.get(plan.dshSessionId) !== node.id) return
      finishActive(plan.dshSessionId, node.id)
      const current = store.nodeById(node.id)
      if (current && (current.status === 'queued' || current.status === 'running')) {
        store.setTaskError(node.id, cleanError(error))
      }
    })
    .finally(() => {
      // Release the in-flight guard once the prompt was accepted/rejected so a
      // later Continue, Resume or Re-evaluate can dispatch this same node again.
      dispatchingNodes.delete(node.id)
      scheduleQueuePump()
    })
}

function dispatchDemo(node: TaskNode): void {
  if (!demo) return
  const inherited = node.parentId !== null
  const previous = node.parentId ? store.nodeById(node.parentId)?.title ?? null : null
  demo.run(node, inherited, previous)
}

function runtimeInfoForDemo(error: string | null): RuntimeInfo {
  return runtimeBase('demo', 'Demo runtime', error)
}

async function startLiveBridge(): Promise<DshBridge> {
  const candidate = new DshBridge({
    bin: process.env.MAGICHAND_DSH_BIN ?? 'dsh',
    dshHome: process.env.MAGICHAND_DSH_HOME,
    cwd: WORKDIR,
    provider: PROVIDER,
    model: MODEL,
    effort: EFFORT,
    debug: DEBUG_DSH,
    patch: path.join(HERE, 'map-protocol.yml'),
  })
  await candidate.start()
  return candidate
}

async function bootstrap(): Promise<void> {
  fs.mkdirSync(STORE_DIR, { recursive: true })

  if (MODE_ENV !== 'demo') {
    try {
      bridge = await startLiveBridge()
    } catch (error) {
      const message = cleanError(error)
      bridge = null
      if (MODE_ENV === 'live') throw new Error(`Could not start the DSH SDK runtime: ${message}`)
      console.warn(`[magichand] DSH unavailable; using the demo runtime. (${message})`)
      store = new ForestStore(
        path.join(STORE_DIR, 'state.demo.json'),
        runtimeInfoForDemo(`DSH unavailable: ${message}`),
        () => seedDemoForest(),
      )
      demo = new DemoRuntime(store)
      store.subscribe(broadcast)
      scheduleQueuePump()
      return
    }
  }

  if (!bridge) {
    store = new ForestStore(
      path.join(STORE_DIR, 'state.demo.json'),
      runtimeInfoForDemo(null),
      () => seedDemoForest(),
    )
    demo = new DemoRuntime(store)
    store.subscribe(broadcast)
    scheduleQueuePump()
    return
  }

  try {
    integration = await connectIntegration(bridge.peerName, {
      request: bridge.request.bind(bridge), storeDir: STORE_DIR,
    })
  } catch (error) {
    bridge.close()
    throw error
  }
  store = new ForestStore(path.join(STORE_DIR, 'state.live.json'), {
    ...runtimeBase('live', 'Local DSH'),
    integrationId: integration?.id,
  })
  integration?.initialize?.(store)
  if (integration?.resolveWork) void store.recoverWorkLinks(integration.resolveWork)
  const initialBoardExtras = currentBoardExtras()
  writeTreeBoards(STORE_DIR, store.state.sessions, store.state.nodes, initialBoardExtras)
  boardExtrasKey = JSON.stringify(initialBoardExtras)
  rememberBoardSessions(store.state.sessions, store.state.nodes)
  store.subscribe(broadcast)

  bridge.onNotification = handleRuntimeNotification
  bridge.onApproval = (approval: ApprovalRequest) => {
    // "Always allow" rules are enforced here: DSH still asks for every call,
    // but we answer matching requests immediately without showing a prompt.
    if (store.isApprovalAutoAllowed(approval.sessionId, approval.toolName, approval.reason)) {
      if (bridge?.decideApproval(approval.id, 'allowed-once')) {
        console.log(
          `[magichand] auto-approved ${approval.toolName} for ${approval.sessionId}: ${approval.reason}`,
        )
      }
      return
    }
    const node = activeNode(approval.sessionId)
    if (node) {
      const current = store.nodeById(node.id)
      if (current) {
        store.updateNode(node.id, {
          activity: [
            ...current.activity,
            {
              id: approval.id,
              kind: 'status' as const,
              name: 'approval/request',
              detail: `${approval.toolName}: ${approval.reason}`,
              at: new Date().toISOString(),
            },
          ].slice(-MAX_ACTIVITY_ITEMS),
        })
      }
    }
    store.addApproval(approval)
  }
  bridge.onApprovalClosed = (id: string) => {
    store.removeApproval(id)
  }
  bridge.onExit = (error: Error) => {
    integration = undefined
    store.setRuntime({
      status: 'error',
      label: 'DSH offline',
      integrationId: undefined,
      error: cleanError(error),
    })
    for (const nodeId of new Set(activeByDshSession.values())) {
      const node = store.nodeById(nodeId)
      if (node && (node.status === 'queued' || node.status === 'running')) {
        store.setTaskError(node.id, cleanError(error), 'bridge-exit')
      }
    }
    activeByDshSession.clear()
    conflictCandidates.clear()
    armedDshSessions.clear()
    detachedDshSessions.clear()
    publishingBySession.clear()
  }

  // Reattach every DSH session this tree has used (main plus inherited forks).
  // Resuming is best-effort: a missing session marks that DSH id unavailable,
  // and the next request forks a fresh inherited session with tree context.
  const resumableDshSessions = new Set<string>()
  for (const session of store.state.sessions) {
    if (store.sessionsFor(session.id).length > 0) {
      resumableDshSessions.add(session.dshSessionId)
    }
  }
  for (const node of store.state.nodes) {
    if (node.execDshSessionId) resumableDshSessions.add(node.execDshSessionId)
  }
  const history = new Map<string, HistoricalTurnCost[]>()
  for (const dshSessionId of resumableDshSessions) {
    try {
      const result = await bridge.resume(dshSessionId)
      const costs = integration?.history?.(result) ?? []
      if (costs.length) history.set(dshSessionId, costs)
    } catch (error) {
      unavailableDshSessions.add(dshSessionId)
      console.warn(
        `[magichand] could not resume DSH session ${dshSessionId}: ${cleanError(error)}`,
      )
    }
  }
  // Cost notifications wake the scheduler; wait until every session is classified.
  for (const [id, costs] of history) store.restoreTurnCosts(id, costs)
  scheduleQueuePump()
}

function createApp(): express.Express {
  const app = express()
  app.disable('x-powered-by')
  // Board stores can be several hundred KB (previews, long graph histories);
  // keep the small limit everywhere else.
  const smallJson = express.json({ limit: '256kb' })
  const boardJson = express.json({ limit: '8mb' })
  app.use((request, response, next) => {
    if (/^\/api\/(?:draw|uilab)\/boards\/?$/.test(request.path)) {
      boardJson(request, response, next)
      return
    }
    smallJson(request, response, next)
  })
  app.use(express.urlencoded({ extended: false, limit: '16kb' }))
  const frameAncestors = (process.env.MAGICHAND_FRAME_ANCESTORS ?? '').trim()
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    if (frameAncestors) {
      response.setHeader('Content-Security-Policy', `frame-ancestors ${frameAncestors}`)
    } else {
      response.setHeader('X-Frame-Options', 'DENY')
    }
    next()
  })
  app.use(accessGate.middleware)
  app.use((request, response, next) => {
    if (!request.path.startsWith('/api')) {
      next()
      return
    }
    response.setHeader('Cache-Control', 'no-store')
    if (!accessGate.isOriginAllowed(request)) {
      response.status(403).json({
        error: 'This workspace API rejected the browser origin.',
      })
      return
    }
    next()
  })

  // File-backed persistence for product boards (/draw and /UILab); the browser
  // keeps localStorage as cache/fallback and syncs through these routes.
  const boardEvents = registerBoardStoreRoutes(app, STORE_DIR)

  app.get('/api/health', (_request, response) => {
    response.json({
      ok: true,
      mode: store.state.runtime.mode,
      status: store.state.runtime.status,
    })
  })

  app.get('/api/state', (_request, response) => {
    response.json(slimStateForClient(store.state))
  })

  if (integration?.routes) {
    const router = express.Router()
    router.use((_request, _response, next) => {
      if (!bridge?.isReady || store.state.runtime.mode !== 'live' || !integration) {
        next('router')
        return
      }
      next()
    })
    integration.routes(router, store)
    app.use(router)
  }

  /** Read one node's full context (result, prompt, todos, chat id) on demand. */
  app.get('/api/nodes/:id/context', (request, response, next) => {
    try {
      const context = buildNodeContext({
        state: store.state,
        nodeId: request.params.id,
        storeDir: STORE_DIR,
        chats: integration?.snapshot?.().chats,
        helperPath: CONTEXT_HELPER,
      })
      if (!context) throw new HttpError(404, 'Node not found.')
      response.json(context)
    } catch (error) {
      next(error)
    }
  })

  /**
   * Rebuild the frontend and restart the local server. The HTTP response is
   * flushed before shutdown; a detached helper starts the new process after
   * this one exits so the restart also works without pm2/systemd. Tasks that
   * were running are saved as queued and resume on the next boot.
   */
  app.post('/api/runtime/restart', async (request, response, next) => {
    try {
      if (!restartRuntime) {
        throw new HttpError(503, 'The local API is still starting. Try again in a moment.')
      }
      if (shuttingDown) throw new HttpError(409, 'The server is already shutting down.')
      if (restartRequested) throw new HttpError(409, 'A restart is already in progress.')
      const body = (request.body ?? {}) as { build?: unknown }
      const shouldBuild = body.build !== false
      restartRequested = true
      let buildOutput = ''
      if (shouldBuild) {
        const outcome = await buildRuntime({ root: ROOT })
        if (!outcome.ok) {
          restartRequested = false
          throw new HttpError(500, `Build failed; the server was not restarted.\n${outcome.output}`)
        }
        buildOutput = outcome.output
      }
      response.once('finish', () => {
        setTimeout(() => restartRuntime?.(), 120).unref()
      })
      response.json({ ok: true, restarting: true, built: shouldBuild, buildOutput })
    } catch (error) {
      restartRequested = false
      next(error)
    }
  })

  app.get('/api/events', (request, response) => {
    // Cross-device board channel shares /api/events so the existing reverse
    // proxy SSE location (buffering off, long timeout) and auth gate apply.
    const channel = typeof request.query.channel === 'string' ? request.query.channel : ''
    const boardKind: BoardStoreKind | null =
      channel === BOARD_EVENT_CHANNELS.draw
        ? 'draw'
        : channel === BOARD_EVENT_CHANNELS.uilab
          ? 'uilab'
          : null
    if (boardKind) {
      boardEvents.subscribe(boardKind, request.query.since, request, response)
      return
    }
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    const delta = request.query.delta === '1'
    const broadcaster = delta ? deltaSseClients : sseClients
    if (delta) deltaSseClients.add(response)
    else addSseClient(response)
    const heartbeat = setInterval(() => {
      broadcaster.ping(response)
    }, 15_000)
    request.on('close', () => {
      clearInterval(heartbeat)
      broadcaster.remove(response)
    })
  })

  app.post('/api/tasks', (request, response, next) => {
    try {
      const body = request.body as {
        prompt?: unknown
        mode?: unknown
        sessionId?: unknown
        references?: unknown
        nodeId?: unknown
        clientSessionId?: unknown
      }
      const prompt = typeof body.prompt === 'string' ? body.prompt : ''
      const mode = body.mode
      if (mode !== 'new' && mode !== 'inherit' && mode !== 'queue') {
        throw new HttpError(400, 'mode must be "inherit", "queue" or "new".')
      }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null
      if (store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const references = sanitizeReferences(body.references, STORE_DIR)
      const { session, node } = store.createTask({
        prompt,
        mode,
        sessionId,
        ...(references.length > 0 ? { references } : {}),
        ...(typeof body.nodeId === 'string' ? { nodeId: body.nodeId } : {}),
        ...(typeof body.clientSessionId === 'string'
          ? { clientSessionId: body.clientSessionId }
          : {}),
      })
      const light = request.query.light === '1'
      const reply: CreateTaskResponse = light
        ? { session, node, revision: store.state.revision }
        : { session, node, state: slimStateForClient(store.state) }
      response.status(201).json(reply)

      // Use the same readiness check for submissions, restarts and completions.
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/notes', (request, response, next) => {
    try {
      const body = request.body as {
        sessionId?: unknown
        content?: unknown
        parentId?: unknown
        references?: unknown
      }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const content = typeof body.content === 'string' ? body.content : ''
      const parentId = typeof body.parentId === 'string' ? body.parentId : undefined
      if (!sessionId) throw new HttpError(400, 'sessionId is required.')
      const references = sanitizeReferences(body.references, STORE_DIR)
      const { node } = store.createNote({
        sessionId,
        content,
        parentId,
        ...(references.length > 0 ? { references } : {}),
      })
      const reply: CreateNoteResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.status(201).json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /** Add a child node from a specific spot in the tree: free thought or agent note. */
  app.post('/api/nodes', (request, response, next) => {
    try {
      const body = request.body as {
        sessionId?: unknown
        parentId?: unknown
        content?: unknown
        mode?: unknown
        references?: unknown
      }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null
      const parentId =
        body.parentId === null
          ? null
          : typeof body.parentId === 'string'
            ? body.parentId
            : undefined
      const content = typeof body.content === 'string' ? body.content : ''
      const mode: NodeCreateMode | null =
        body.mode === 'thought' || body.mode === 'agent' ? body.mode : null
      if (!mode) throw new HttpError(400, 'mode must be "thought" or "agent".')
      if (!parentId && !sessionId) throw new HttpError(400, 'sessionId or parentId is required.')
      if (mode === 'agent' && store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const references = sanitizeReferences(body.references, STORE_DIR)
      const { node } = store.createMapNode({
        sessionId,
        parentId,
        content,
        mode,
        ...(references.length > 0 ? { references } : {}),
      })
      const reply: CreateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.status(201).json(reply)
      if (mode === 'agent') scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /** Create an empty tree without running any task or calling the model. */
  app.post('/api/sessions', (request, response, next) => {
    try {
      const body = (request.body ?? {}) as { title?: unknown }
      const title = typeof body.title === 'string' ? body.title : undefined
      const { session } = store.createEmptySession({ title })
      const reply: CreateSessionResponse =
        request.query.light === '1'
          ? { session, revision: store.state.revision }
          : { session, state: slimStateForClient(store.state) }
      response.status(201).json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Rename any tree (including archived ones) without touching its nodes. */
  app.patch('/api/sessions/:id', (request, response, next) => {
    try {
      const body = (request.body ?? {}) as { title?: unknown }
      if (typeof body.title !== 'string') throw new HttpError(400, 'title must be a string.')
      const session = store.renameSession(request.params.id, body.title)
      const reply: SessionUpdateResponse =
        request.query.light === '1'
          ? { session, revision: store.state.revision }
          : { session, state: slimStateForClient(store.state) }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Archive any tree without deleting it; queued nodes pause until restored. */
  app.post('/api/sessions/:id/archive', (request, response, next) => {
    try {
      const session = store.archiveSession(request.params.id)
      const reply: SessionUpdateResponse =
        request.query.light === '1'
          ? { session, revision: store.state.revision }
          : { session, state: slimStateForClient(store.state) }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Restore an archived tree to the active forest and resume its queue. */
  app.post('/api/sessions/:id/restore', (request, response, next) => {
    try {
      const session = store.restoreSession(request.params.id)
      const reply: SessionUpdateResponse =
        request.query.light === '1'
          ? { session, revision: store.state.revision }
          : { session, state: slimStateForClient(store.state) }
      response.json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /** Send an existing free thought to the agent without changing its tree position. */
  app.post('/api/nodes/:id/ask', (request, response, next) => {
    try {
      if (store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const { node } = store.queueNodeForAgent(request.params.id)
      const reply: CreateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /** Re-run a failed node, or continue an interrupted one from its saved progress. */
  app.post('/api/nodes/:id/retry', (request, response, next) => {
    try {
      if (store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const { node } = store.retryFailedNode(request.params.id)
      const reply: UpdateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /** Continue an interrupted node with its preserved progress and session. */
  app.post('/api/nodes/:id/continue', (request, response, next) => {
    try {
      if (store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const { node } = store.continueInterruptedNode(request.params.id)
      const reply: UpdateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /** Stop a queued or running task while keeping its progress for Resume. */
  app.post('/api/nodes/:id/stop', (request, response, next) => {
    try {
      const existing = store.nodeById(request.params.id)
      const { node } = store.stopNode(request.params.id)
      if (demo) demo.stop(node.id)
      // Detach any in-flight live run so late events cannot overwrite the
      // stopped node or a later resumed run. The old DSH session stays busy
      // until its turn ends or the agent goes idle.
      if (existing && (existing.status === 'running' || existing.status === 'queued')) {
        for (const [dshSessionId, nodeId] of activeByDshSession) {
          if (nodeId === node.id) {
            detachedDshSessions.set(dshSessionId, node.id)
            finishActive(dshSessionId, node.id)
          }
        }
      }
      const reply: UpdateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** Resume a task stopped by the user, preserving any partial progress. */
  app.post('/api/nodes/:id/resume', (request, response, next) => {
    try {
      if (store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const { node } = store.resumeNode(request.params.id)
      const reply: UpdateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  /**
   * Delete a single node; its children stay in the tree and are reattached to
   * its parent. A running task must be stopped first.
   */
  app.delete('/api/nodes/:id', (request, response, next) => {
    try {
      const target = store.nodeById(request.params.id)
      if (!target) throw new HttpError(404, 'Task not found.')
      if (
        target.status === 'running' ||
        new Set(activeByDshSession.values()).has(target.id) ||
        dispatchingNodes.has(target.id)
      ) {
        throw new HttpError(409, 'Stop the running task before deleting this node.')
      }
      const { removedIds, reparentedIds } = store.deleteNode(request.params.id)
      const reply: DeleteNodeResponse = { removedIds, reparentedIds, state: slimStateForClient(store.state) }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /** A person opened this node; clear its unread-result marker. */
  app.post('/api/nodes/:id/read', (request, response, next) => {
    try {
      const { node } = store.markResultRead(request.params.id)
      const reply: UpdateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
    } catch (error) {
      next(error)
    }
  })

  /**
   * Edit a node's input. `reevaluate: true` re-queues the node so the agent can
   * judge the revised input; otherwise evaluated nodes are marked stale.
   */
  app.patch('/api/nodes/:id', (request, response, next) => {
    try {
      const body = (request.body ?? {}) as { content?: unknown; reevaluate?: unknown }
      const content = typeof body.content === 'string' ? body.content : ''
      const reevaluate = body.reevaluate === true
      if (reevaluate && store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      const { node } = store.updateNodeContent(request.params.id, { content, reevaluate })
      const reply: UpdateNodeResponse =
        request.query.light === '1'
          ? { node, revision: store.state.revision }
          : { node, state: slimStateForClient(store.state) }
      response.json(reply)
      if (reevaluate) scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/approvals/:id', (request, response, next) => {
    try {
      const decision = (request.body as { decision?: unknown })?.decision
      if (
        decision !== 'allowed-once' &&
        decision !== 'always' &&
        decision !== 'rejected' &&
        decision !== 'cancelled'
      ) {
        throw new HttpError(
          400,
          'decision must be "allowed-once", "always", "rejected" or "cancelled".',
        )
      }
      const id = request.params.id
      if (!bridge) throw new HttpError(409, 'The demo runtime does not have pending approvals.')
      if (decision === 'always') {
        const approval = store.state.runtime.pendingApprovals.find((item) => item.id === id)
        if (!approval) throw new HttpError(404, 'That approval is no longer pending.')
        if (!bridge.decideApproval(id, 'allowed-once')) {
          throw new HttpError(404, 'That approval is no longer pending.')
        }
        store.removeApproval(id)
        const remembered = store.allowApprovalAlways(approval)
        if (!remembered) throw new HttpError(404, 'The tree for this approval no longer exists.')
        // Also clear any other pending requests that the new rule already covers.
        let autoApproved = 1
        for (const pending of [...store.state.runtime.pendingApprovals]) {
          if (
            pending.id !== id &&
            store.isApprovalAutoAllowed(pending.sessionId, pending.toolName, pending.reason) &&
            bridge.decideApproval(pending.id, 'allowed-once')
          ) {
            store.removeApproval(pending.id)
            autoApproved += 1
          }
        }
        response.json({ ok: true, autoApproved })
        return
      }
      if (!bridge.decideApproval(id, decision)) throw new HttpError(404, 'That approval is no longer pending.')
      store.removeApproval(id)
      response.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/references', express.raw({ type: () => true, limit: MAX_REFERENCE_BYTES }), async (request, response, next) => {
    try {
      const name = typeof request.query.name === 'string' ? request.query.name.trim() : ''
      if (!name) throw new HttpError(400, 'A reference file name is required.')
      const data = Buffer.isBuffer(request.body) ? request.body : null
      if (!data || data.length === 0) throw new HttpError(400, 'The reference file is empty.')
      const mime = typeof request.query.type === 'string' ? request.query.type : undefined
      const reference = await saveReference(STORE_DIR, { name, mime, data })
      response.status(201).json(reference)
    } catch (error) {
      next(error)
    }
  })

  const fileRoots = [...defaultFileRoots(WORKDIR), ROOT, referencesDir(STORE_DIR)]

  app.get('/api/files', async (request, response, next) => {
    try {
      const requested = typeof request.query.path === 'string' ? request.query.path : ''
      if (!requested.trim()) throw new HttpError(400, 'path is required.')
      const resolved = resolveWorkspaceFile(requested, fileRoots)
      if (resolved.status === 'forbidden') {
        throw new HttpError(403, 'That file is outside the allowed workspaces.')
      }
      if (resolved.status === 'missing') throw new HttpError(404, 'File not found.')
      const preview = await readFilePreview(resolved.logicalPath)
      if (preview.kind === 'directory') {
        const parent = path.dirname(resolved.logicalPath)
        if (parent !== resolved.logicalPath) {
          const resolvedParent = resolveWorkspaceFile(parent, fileRoots)
          if (resolvedParent.status === 'ok') preview.parent = resolvedParent.logicalPath
        }
      }
      response.json(preview)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/files/table', async (request, response, next) => {
    try {
      const requested = typeof request.query.path === 'string' ? request.query.path : ''
      if (!requested.trim()) throw new HttpError(400, 'path is required.')
      const resolved = resolveWorkspaceFile(requested, fileRoots)
      if (resolved.status === 'forbidden') {
        throw new HttpError(403, 'That file is outside the allowed workspaces.')
      }
      if (resolved.status === 'missing') throw new HttpError(404, 'File not found.')
      if (fileKindFor(resolved.logicalPath) !== 'csv') {
        throw new HttpError(400, 'This file is not a CSV or TSV table.')
      }
      const numeric = (value: unknown, fallback: number): number => {
        if (typeof value !== 'string' || !value.trim()) return fallback
        const parsed = Number(value)
        return Number.isFinite(parsed) ? parsed : fallback
      }
      const sortRaw =
        typeof request.query.sort === 'string' && request.query.sort.trim()
          ? Number(request.query.sort)
          : NaN
      const page = await readCsvTablePage(resolved.logicalPath, {
        offset: numeric(request.query.offset, 0),
        limit: numeric(request.query.limit, 100),
        search: typeof request.query.search === 'string' ? request.query.search : '',
        sortColumn: Number.isInteger(sortRaw) ? sortRaw : null,
        sortDir: request.query.dir === 'desc' ? 'desc' : 'asc',
      })
      response.json(page)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/files/raw', (request, response, next) => {
    try {
      const requested = typeof request.query.path === 'string' ? request.query.path : ''
      if (!requested.trim()) throw new HttpError(400, 'path is required.')
      const resolved = resolveWorkspaceFile(requested, fileRoots)
      if (resolved.status === 'forbidden') {
        throw new HttpError(403, 'That file is outside the allowed workspaces.')
      }
      if (resolved.status === 'missing') throw new HttpError(404, 'File not found.')
      const stat = fs.statSync(resolved.realPath)
      if (!stat.isFile()) throw new HttpError(400, 'That path is a directory.')
      const contentType = rawContentType(resolved.logicalPath, fileKindFor(resolved.logicalPath))
      const download = request.query.download === '1'
      const fileName = path.basename(resolved.logicalPath)
      const asciiName = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
      response.setHeader('Content-Type', contentType)
      response.setHeader(
        'Content-Disposition',
        `${download ? 'attachment' : 'inline'}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      )
      response.sendFile(resolved.realPath, { dotfiles: 'allow' })
    } catch (error) {
      next(error)
    }
  })

  const dist = path.join(ROOT, 'dist')
  const indexHtml = path.join(dist, 'index.html')
  const drawHtml = path.join(dist, 'draw.html')
  const uilabHtml = path.join(dist, 'uilab.html')
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(dist, { index: false }))
    app.get(/^\/draw(?:\/.*)?$/, (_request, response) => {
      // /draw is a separate HTML entry so draw-only changes never require
      // importing draw code or styles into the main app bundle.
      response.sendFile(fs.existsSync(drawHtml) ? drawHtml : indexHtml, { dotfiles: 'allow' })
    })
    app.get(/^\/uilab(?:\/.*)?$/i, (_request, response) => {
      // /UILab (case-insensitive) is a separate HTML entry like /draw; older
      // servers without this route still work via the src/main.tsx fallback.
      response.sendFile(fs.existsSync(uilabHtml) ? uilabHtml : indexHtml, { dotfiles: 'allow' })
    })
    app.get(/^(?!\/api).*/, (_request, response) => {
      // dist may live under a dot-prefixed directory; allow that fixed path.
      response.sendFile(indexHtml, { dotfiles: 'allow' })
    })
  } else {
    app.get('/', (_request, response) => {
      response
        .type('text/plain')
        .send('Magichand API is running. Start the Vite dev server with `npm run dev` to view the UI.')
    })
  }

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    const bodyErrorStatus =
      error && typeof error === 'object' && typeof (error as { status?: unknown }).status === 'number'
        ? ((error as { status: number }).status)
        : null
    const status =
      error instanceof HttpError
        ? error.status
        : bodyErrorStatus && bodyErrorStatus >= 400 && bodyErrorStatus < 500
          ? bodyErrorStatus
          : 500
    const message = cleanError(error)
    if (status >= 500) console.error('[magichand] request failed:', error)
    response.status(status).json({ error: message })
  })

  return app
}

async function main(): Promise<void> {
  const passwords = new PasswordService(AUTH_FILE)
  if (passwords.error) {
    console.warn(`[magichand] could not read password file ${AUTH_FILE}: ${passwords.error}`)
  }
  accessGate = new AccessGate({
    passwords,
    publicOrigins: parsePublicOrigins(process.env.MAGICHAND_PUBLIC_ORIGINS),
  })
  await bootstrap()
  const app = createApp()
  const server = app.listen(PORT, HOST, () => {
    console.log(`[magichand] ${store.state.runtime.label} · ${PROVIDER}/${MODEL}`)
    console.log(`[magichand] http://${HOST}:${PORT}`)
    console.log(`[magichand] workspace: ${WORKDIR}`)
    if (accessGate.enabled) {
      console.log(
        `[magichand] password gate: on${
          accessGate.publicOrigins.length
            ? ` · public origins: ${accessGate.publicOrigins.join(', ')}`
            : ' · same-host public origins allowed'
        }`,
      )
    } else {
      console.log(
        '[magichand] password gate: off · localhost only; set an access password at /__gate',
      )
    }
  })

  const shutdown = () => {
    if (shuttingDown) return
    shuttingDown = true
    sseClients.closeAll()
    deltaSseClients.closeAll()
    demo?.dispose()
    store.markInterrupted()
    store.persist()
    bridge?.close()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 1_500).unref()
  }
  restartRuntime = () => {
    if (!shuttingDown && !isSupervisorManaged()) {
      const launched = launchRestartHelper({ root: ROOT, pid: process.pid })
      if (!launched) {
        console.error('[magichand] restart helper could not be launched; exiting without restart')
      }
    }
    shutdown()
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.on('uncaughtException', (error) => {
    console.error('[magichand] uncaught exception:', error)
  })
  process.on('unhandledRejection', (error) => {
    console.error('[magichand] unhandled rejection:', error)
  })
}

main().catch((error) => {
  console.error('[magichand] failed to start:', error)
  process.exitCode = 1
})
