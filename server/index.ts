import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express, { type NextFunction, type Request, type Response } from 'express'
import type {
  ApprovalRequest,
  CreateNoteResponse,
  CreateTaskResponse,
  RuntimeInfo,
  SessionRecord,
  TaskActivity,
  TaskNode,
  TodoItem,
} from '../shared/types'
import { clip } from '../shared/title'
import { AccessGate, parsePublicOrigins } from './access'
import { DshBridge } from './dsh-bridge'
import { PasswordService } from './password'
import { DemoRuntime } from './demo-runtime'
import { seedDemoForest } from './demo-seed'
import { parseMapResult } from './map-protocol'
import { ForestStore, HttpError } from './store'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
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
const HOST = '127.0.0.1'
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

let accessGate: AccessGate
let store: ForestStore
let bridge: DshBridge | null = null
let demo: DemoRuntime | null = null
const activeByDshSession = new Map<string, string>()
const contextUnavailable = new Set<string>()
const sseClients = new Set<Response>()
const dispatchingNotes = new Set<string>()
let queuePumpScheduled = false

function runtimeBase(mode: RuntimeInfo['mode'], label: string, error: string | null = null): RuntimeInfo {
  return {
    mode,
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

function broadcast(): void {
  const payload = `event: state\ndata: ${JSON.stringify(store.state)}\n\n`
  for (const client of sseClients) {
    try {
      client.write(payload)
    } catch {
      sseClients.delete(client)
    }
  }
  scheduleQueuePump()
}

function addSseClient(response: Response): void {
  sseClients.add(response)
  response.write(`event: state\ndata: ${JSON.stringify(store.state)}\n\n`)
}

function scheduleQueuePump(): void {
  if (queuePumpScheduled) return
  queuePumpScheduled = true
  setTimeout(() => {
    queuePumpScheduled = false
    pumpQueuedNotes()
  }, 120)
}

/**
 * Notes are the only queued nodes. The normal prompt API keeps its one-active
 * task restriction, while human nodes are allowed to wait for the current turn.
 */
function pumpQueuedNotes(): void {
  if (!store) return
  if (bridge && !bridge.isReady) return
  if (!bridge && !demo) return
  for (const session of store.state.sessions) {
    const nodes = store.sessionsFor(session.id)
    if (nodes.some((node) => node.status === 'running')) continue
    if (bridge && activeByDshSession.has(session.dshSessionId)) continue
    const next = nodes.find(
      (node) =>
        node.kind === 'note' && node.status === 'queued' && !dispatchingNotes.has(node.id),
    )
    if (!next) continue
    dispatchingNotes.add(next.id)
    if (bridge) dispatchLive(next, session)
    else dispatchDemo(next, session)
  }
}

function promptForNode(node: TaskNode): string {
  if ((node.kind ?? 'task') !== 'note') return node.prompt
  return [
    '[Human node inserted into the shared project map]',
    'A human added this node while the project is at this stage. Read it together with the session context and decide whether it needs a response or action.',
    '--- HUMAN NODE ---',
    node.prompt,
    '--- END HUMAN NODE ---',
    'If it changes the plan, answers a question, or reveals work, act on it or respond concisely.',
    'If it requires no action, reply exactly "No action needed."',
  ].join('\n')
}

function completeWithResult(node: TaskNode, raw: string, finishReason: string): void {
  const parsed = parseMapResult(raw ?? '')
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
    ...(parsed.intent ? { summary: parsed.intent } : {}),
    ...(parsed.outcome ? { outcome: parsed.outcome } : {}),
  })
  if (parsed.artifacts.length > 0) store.addArtifacts(node.id, parsed.artifacts)
}

function extractText(content: unknown): string {
  if (!content) return ''
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter((block) => block && typeof block === 'object' && (block as any).type === 'text')
    .map((block) => String((block as any).text ?? ''))
    .filter(Boolean)
    .join('\n\n')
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

function toolActivity(callId: string, name: string, detail: string): TaskActivity {
  return {
    id: callId || `call-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    kind: 'tool',
    name,
    detail,
    at: new Date().toISOString(),
  }
}

function activeNode(sessionId: string): TaskNode | undefined {
  const nodeId = activeByDshSession.get(sessionId)
  if (!nodeId) return undefined
  return store.nodeById(nodeId)
}

function finishActive(sessionId: string, nodeId: string): void {
  if (activeByDshSession.get(sessionId) === nodeId) activeByDshSession.delete(sessionId)
}

function markActiveNode(sessionId: string, nodeId: string): void {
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
    })
  }
  finishActive(sessionId, node.id)
}

function handleDshEvent(sessionId: string, event: any): void {
  const node = activeNode(sessionId)
  if (!node) return
  const type = String(event?.type ?? '')
  const data = event?.data ?? {}
  const markRunning = () => {
    if (node.status === 'queued') {
      store.updateNode(node.id, {
        status: 'running',
        startedAt: node.startedAt ?? new Date().toISOString(),
      })
    }
  }

  switch (type) {
    case 'turn/start': {
      markRunning()
      break
    }
    case 'user/message': {
      if (data?.source?.kind === 'user') markRunning()
      break
    }
    case 'assistant/message': {
      markRunning()
      const text = extractText(data?.message?.content).trim()
      if (text) store.updateNode(node.id, { result: text })
      break
    }
    case 'tool/call': {
      markRunning()
      const name = String(data?.name ?? 'tool')
      const entry = toolActivity(
        String(data?.callId ?? ''),
        name,
        describeCall(String(data?.arguments ?? '')),
      )
      const current = store.nodeById(node.id)
      store.updateNode(node.id, {
        activity: [...(current?.activity ?? []), entry].slice(-40),
      })
      break
    }
    case 'todo/write': {
      const todos = normalizeTodos(data?.todos)
      store.updateNode(node.id, { todos })
      break
    }
    case 'turn/end': {
      const current = store.nodeById(node.id) ?? node
      handleTurnEnd(sessionId, current, data?.reason)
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
      const node = activeNode(sessionId)
      if (!node) return
      if (params.status === 'running') {
        if (node.status === 'queued') {
          store.updateNode(node.id, {
            status: 'running',
            startedAt: node.startedAt ?? new Date().toISOString(),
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
          })
        }
        finishActive(sessionId, node.id)
      }
    }
  } catch (error) {
    console.error('[magichand] DSH notification handling failed:', error)
  }
}

function dispatchLive(node: TaskNode, session: SessionRecord): void {
  if (!bridge?.isReady) {
    store.setTaskError(node.id, 'The local DSH runtime is not connected.')
    return
  }
  markActiveNode(session.dshSessionId, node.id)
  bridge
    .prompt(session.dshSessionId, promptForNode(node))
    .then((receipt) => {
      const current = store.nodeById(node.id)
      if (!current) return
      if (current.status === 'queued') {
        store.updateNode(node.id, {
          status: 'running',
          startedAt: current.startedAt ?? new Date().toISOString(),
          dshMessageId: receipt.messageId,
        })
      } else {
        store.updateNode(node.id, { dshMessageId: receipt.messageId })
      }
    })
    .catch((error) => {
      finishActive(session.dshSessionId, node.id)
      const current = store.nodeById(node.id)
      if (current && (current.status === 'queued' || current.status === 'running')) {
        store.setTaskError(node.id, cleanError(error))
      }
    })
}

function dispatchDemo(node: TaskNode, session: SessionRecord): void {
  if (!demo) return
  const inherited = node.parentId !== null
  const previous =
    session.id && inherited
      ? store.sessionsFor(session.id).filter((item) => item.id !== node.id).at(-1)?.title ?? null
      : null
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

  store = new ForestStore(path.join(STORE_DIR, 'state.live.json'), runtimeBase('live', 'Local DSH'))
  store.subscribe(broadcast)

  bridge.onNotification = handleRuntimeNotification
  bridge.onApproval = (approval: ApprovalRequest) => {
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
          ].slice(-40),
        })
      }
    }
    store.addApproval(approval)
  }
  bridge.onApprovalClosed = (id: string) => {
    store.removeApproval(id)
  }
  bridge.onExit = (error: Error) => {
    store.setRuntime({
      status: 'error',
      label: 'DSH offline',
      error: cleanError(error),
    })
    for (const nodeId of new Set(activeByDshSession.values())) {
      const node = store.nodeById(nodeId)
      if (node && (node.status === 'queued' || node.status === 'running')) {
        store.setTaskError(node.id, cleanError(error), 'bridge-exit')
      }
    }
    activeByDshSession.clear()
  }

  // Reattach context from a previous process. Resuming is best-effort: a
  // missing session produces a warning instead of preventing the UI from
  // opening. New nodes in that visual tree will still run.
  const resumable = store.state.sessions.filter((session) =>
    store.sessionsFor(session.id).length > 0,
  )
  for (const session of resumable) {
    try {
      await bridge.resume(session.dshSessionId)
    } catch (error) {
      contextUnavailable.add(session.id)
      console.warn(
        `[magichand] could not resume DSH session ${session.dshSessionId}: ${cleanError(error)}`,
      )
    }
  }
  scheduleQueuePump()
}

function createApp(): express.Express {
  const app = express()
  app.disable('x-powered-by')
  app.use(express.json({ limit: '256kb' }))
  app.use(express.urlencoded({ extended: false, limit: '16kb' }))
  app.use((_request, response, next) => {
    response.setHeader('X-Content-Type-Options', 'nosniff')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Frame-Options', 'DENY')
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

  app.get('/api/health', (_request, response) => {
    response.json({
      ok: true,
      mode: store.state.runtime.mode,
      status: store.state.runtime.status,
    })
  })

  app.get('/api/state', (_request, response) => {
    response.json(store.state)
  })

  app.get('/api/events', (request, response) => {
    response.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    addSseClient(response)
    const heartbeat = setInterval(() => {
      try {
        response.write(': keep-alive\n\n')
      } catch {
        // close handler cleans up
      }
    }, 15_000)
    request.on('close', () => {
      clearInterval(heartbeat)
      sseClients.delete(response)
    })
  })

  app.post('/api/tasks', (request, response, next) => {
    try {
      const body = request.body as { prompt?: unknown; mode?: unknown; sessionId?: unknown }
      const prompt = typeof body.prompt === 'string' ? body.prompt : ''
      const mode = body.mode === 'new' ? 'new' : body.mode === 'inherit' ? 'inherit' : null
      if (!mode) throw new HttpError(400, 'mode must be "inherit" or "new".')
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : null
      if (store.state.runtime.mode === 'live' && !bridge?.isReady) {
        throw new HttpError(503, 'The local DSH runtime is offline. Restart the local API and retry.')
      }
      if (mode === 'inherit' && sessionId && contextUnavailable.has(sessionId)) {
        throw new HttpError(
          409,
          'The DSH context for this tree could not be restored after a restart. Start a new tree.',
        )
      }

      const { session, node } = store.createTask({ prompt, mode, sessionId })
      const reply: CreateTaskResponse = { session, node, state: store.state }
      response.status(201).json(reply)

      setImmediate(() => {
        try {
          if (store.state.runtime.mode === 'demo') dispatchDemo(node, session)
          else dispatchLive(node, session)
        } catch (error) {
          store.setTaskError(node.id, cleanError(error))
          console.error('[magichand] task dispatch failed:', error)
        }
      })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/notes', (request, response, next) => {
    try {
      const body = request.body as { sessionId?: unknown; content?: unknown }
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const content = typeof body.content === 'string' ? body.content : ''
      if (!sessionId) throw new HttpError(400, 'sessionId is required.')
      const { node } = store.createNote({ sessionId, content })
      const reply: CreateNoteResponse = { node, state: store.state }
      response.status(201).json(reply)
      scheduleQueuePump()
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/approvals/:id', (request, response, next) => {
    try {
      const decision = (request.body as { decision?: unknown })?.decision
      if (decision !== 'allowed-once' && decision !== 'rejected' && decision !== 'cancelled') {
        throw new HttpError(400, 'decision must be "allowed-once", "rejected" or "cancelled".')
      }
      const id = request.params.id
      if (!bridge) throw new HttpError(409, 'The demo runtime does not have pending approvals.')
      if (!bridge.decideApproval(id, decision)) throw new HttpError(404, 'That approval is no longer pending.')
      store.removeApproval(id)
      response.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  const dist = path.join(ROOT, 'dist')
  const indexHtml = path.join(dist, 'index.html')
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(dist, { index: false }))
    app.get(/^(?!\/api).*/, (_request, response) => {
      response.sendFile(indexHtml)
    })
  } else {
    app.get('/', (_request, response) => {
      response
        .type('text/plain')
        .send('Magichand API is running. Start the Vite dev server with `npm run dev` to view the UI.')
    })
  }

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    const status = error instanceof HttpError ? error.status : 500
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
    for (const client of sseClients) {
      try {
        client.end()
      } catch {
        // ignore
      }
    }
    sseClients.clear()
    demo?.dispose()
    for (const node of store.state.nodes) {
      if (node.status === 'queued' || node.status === 'running') {
        store.updateNode(
          node.id,
          {
            status: 'error',
            error: 'Interrupted when the local server stopped before this task finished.',
            finishReason: 'interrupted',
          },
          false,
        )
      }
    }
    store.persist()
    bridge?.close()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 1_500).unref()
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
