#!/usr/bin/env node
/**
 * cohub-dsh-shim.mjs
 *
 * A drop-in stand-in for `dsh --profile sdk` backed by Cohub.
 *
 * Magic Hand talks newline-delimited JSON-RPC 2.0 over stdio. This shim maps:
 *   Magic Hand tree      <-> Cohub chat (session) in the current Space
 *   Magic Hand task node <-> one Cohub turn (spaces prompt --wait)
 *
 * Cohub access goes through the local `cohub` CLI, so whatever Space the
 * process is running in (COHUB_SPACE_ID) is the Space that receives the chats.
 *
 * Env:
 *   COHUB_BIN        cohub executable (default: cohub)
 *   COHUB_SHIM_MAP   mapping file (default: <cwd>/.magichand/cohub-session-map.json)
 *   COHUB_PROMPT_TIMEOUT  passed to `cohub spaces prompt --timeout` (default 60m)
 */
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import readline from 'node:readline'

const COHUB = process.env.COHUB_BIN || 'cohub'
const MAP_FILE =
  process.env.COHUB_SHIM_MAP || path.join(process.env.MAGICHAND_STORE_DIR || path.join(process.cwd(), '.magichand'), 'cohub-session-map.json')
const PROMPT_TIMEOUT = process.env.COHUB_PROMPT_TIMEOUT || '60m'
// After a wait timeout, keep polling the created turn instead of failing it.
const RECOVERY_POLL_MS = Number(process.env.COHUB_RECOVERY_POLL_MS) || 5_000
const RECOVERY_TIMEOUT_MS = Number(process.env.COHUB_RECOVERY_TIMEOUT_MS) || 90 * 60 * 1000
const DEBUG = process.env.COHUB_SHIM_DEBUG === '1'
const MODEL_LABEL = process.env.COHUB_MODEL_ID || 'deepseek-flash'

const log = (...args) => {
  if (DEBUG) process.stderr.write(`[cohub-shim] ${args.join(' ')}\n`)
}

// ---------------------------------------------------------------- mapping
// Entries are keyed by DSH session id. Older map files stored the Cohub chat
// id as a plain string; newer entries keep the latest settled turn id and
// native-fork lineage alongside it.
function loadMap() {
  try {
    const data = JSON.parse(fs.readFileSync(MAP_FILE, 'utf8'))
    if (!data || typeof data !== 'object') return {}
    const normalized = {}
    for (const [key, value] of Object.entries(data)) {
      if (typeof value === 'string' && value) normalized[key] = { cohubId: value }
      else if (value && typeof value === 'object' && typeof value.cohubId === 'string') {
        normalized[key] = { ...value }
      }
    }
    return normalized
  } catch {
    return {}
  }
}
const mapping = loadMap()
function mapEntry(sessionId) {
  const entry = mapping[String(sessionId || '')]
  return entry && typeof entry.cohubId === 'string' ? entry : null
}
function saveMap() {
  try {
    fs.mkdirSync(path.dirname(MAP_FILE), { recursive: true })
    const temp = `${MAP_FILE}.${process.pid}.tmp`
    fs.writeFileSync(temp, JSON.stringify(mapping, null, 2))
    fs.renameSync(temp, MAP_FILE)
  } catch (error) {
    log('failed to write map', String(error))
  }
}
function updateMapEntry(sessionId, patch) {
  const existing = mapEntry(sessionId) || {}
  mapping[sessionId] = { ...existing, ...patch }
  saveMap()
}

// ---------------------------------------------------------------- stdio wire
function send(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`)
}
function respond(id, result) {
  send({ jsonrpc: '2.0', id, result })
}
function fail(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } })
}
function notify(method, params) {
  send({ jsonrpc: '2.0', method, params })
}
function emitEvent(sessionId, event) {
  notify('session.event', { sessionId, event })
}
function emitStatus(sessionId, status) {
  notify('session.status', { sessionId, status })
}

// ---------------------------------------------------------------- helpers
function readPatch(patchPath) {
  if (!patchPath) return ''
  try {
    const raw = fs.readFileSync(patchPath, 'utf8')
    const lines = raw.split(/\r?\n/)
    const start = lines.findIndex((line) => /^\s*personaPrefix:\s*\|/.test(line))
    if (start < 0) return ''
    const indent = (lines[start].match(/^\s*/) || [''])[0].length
    const out = []
    for (let i = start + 1; i < lines.length; i += 1) {
      const line = lines[i]
      if (!line.trim()) {
        out.push('')
        continue
      }
      const lead = (line.match(/^\s*/) || [''])[0].length
      if (lead <= indent && /^\s*\S/.test(line)) break
      out.push(line.slice(Math.min(indent + 2, lead)))
    }
    return out.join('\n').trim()
  } catch (error) {
    log('could not read patch', String(error))
    return ''
  }
}

/** Pull the actual task text out of Magic Hand's prompt wrapper. */
function taskBody(text) {
  const raw = String(text || '')
  const human = /--- HUMAN NODE[^\n]*---\n([\s\S]*?)\n--- END HUMAN NODE ---/.exec(raw)
  if (human && human[1].trim()) return human[1].trim()
  const task = /--- USER TASK ---\n([\s\S]*)$/.exec(raw)
  if (task && task[1].trim()) return task[1].trim()
  return raw
}

function deriveTitle(text) {
  const clean = taskBody(text)
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter(Boolean)
  const pick = clean.find((part) => !part.startsWith('[')) || clean[0] || 'Magic Hand task'
  const firstLine = pick.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)[0] || pick
  return firstLine.replace(/^#+\s*/, '').slice(0, 80)
}

function runCohub(args, { input, timeoutMs } = {}) {
  return new Promise((resolve) => {
    const child = spawn(COHUB, args, { stdio: ['pipe', 'pipe', 'pipe'], env: process.env })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    let timer = null
    if (timeoutMs) {
      timer = setTimeout(() => {
        try {
          child.kill('SIGTERM')
        } catch {}
      }, timeoutMs)
    }
    child.on('error', (error) => {
      if (timer) clearTimeout(timer)
      resolve({ code: 1, stdout, stderr: `${stderr}\n${String(error)}` })
    })
    child.on('close', (code) => {
      if (timer) clearTimeout(timer)
      resolve({ code: code ?? 1, stdout, stderr })
    })
    if (input !== undefined) {
      child.stdin.write(input)
    }
    child.stdin.end()
  })
}

function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    // CLI output occasionally carries a leading notice; try the last JSON object.
    const start = text.indexOf('{')
    if (start >= 0) {
      try {
        return JSON.parse(text.slice(start))
      } catch {}
    }
    return null
  }
}

/** Apply one JSON-patch-like op to a block value (only the paths we need). */
function setPath(target, segs, value) {
  let cursor = target
  for (let i = 0; i < segs.length - 1; i += 1) {
    const key = segs[i]
    if (cursor[key] === undefined || cursor[key] === null || typeof cursor[key] !== 'object') {
      cursor[key] = {}
    }
    cursor = cursor[key]
  }
  cursor[segs[segs.length - 1]] = value
}
function appendPath(target, segs, value) {
  const last = segs[segs.length - 1]
  let cursor = target
  for (let i = 0; i < segs.length - 1; i += 1) {
    const key = segs[i]
    if (cursor[key] === undefined || cursor[key] === null || typeof cursor[key] !== 'object') {
      cursor[key] = {}
    }
    cursor = cursor[key]
  }
  const prev = cursor[last]
  cursor[last] = typeof prev === 'string' ? `${prev}${value}` : `${prev ?? ''}${value}`
}

// ---------------------------------------------------------------- turn runner
const active = new Map() // dsh sessionId -> { child, tail }
let shuttingDown = false

async function lastSettledTurnId(cohubId) {
  const listed = await runCohub(['spaces', 'sessions', 'turns', 'ls', cohubId, '--json'], {
    timeoutMs: 60_000,
  })
  if (listed.code !== 0) return null
  const parsed = parseJson(listed.stdout)
  const turns = Array.isArray(parsed?.turns) ? parsed.turns : []
  for (let i = turns.length - 1; i >= 0; i -= 1) {
    const turn = turns[i]
    if (!turn || typeof turn.id !== 'string') continue
    const status = String(turn.status || '')
    if (!['running', 'queued', 'pending', 'in_progress'].includes(status)) return turn.id
  }
  return null
}

/**
 * Fork the parent's Cohub chat from its latest settled turn. The new chat
 * inherits the full conversation instead of starting from an empty prompt.
 */
async function forkCohubChat(sourceCohubId, turnId, title) {
  const args = ['spaces', 'sessions', 'turns', 'fork', sourceCohubId, turnId, '--json']
  if (title) args.push('--title', title)
  const forked = await runCohub(args, { timeoutMs: 60_000 })
  const parsed = parseJson(forked.stdout)
  const cohubId = parsed?.session?.id || parsed?.id
  if (forked.code !== 0 || !cohubId) {
    return {
      cohubId: null,
      detail: (forked.stderr || forked.stdout || '').trim().slice(-300),
    }
  }
  log('forked cohub chat', cohubId, 'from', sourceCohubId, turnId)
  return { cohubId, detail: '' }
}

async function forkCohubSession(sourceDshSessionId, title) {
  const source = mapEntry(sourceDshSessionId)
  if (!source?.cohubId) return null
  const turnId = source.turnId || (await lastSettledTurnId(source.cohubId))
  if (!turnId) return null
  const forked = await forkCohubChat(source.cohubId, turnId, title)
  if (!forked.cohubId) {
    log('native fork failed, creating a fresh chat instead:', forked.detail)
    return null
  }
  return {
    cohubId: forked.cohubId,
    forkedFrom: { sessionId: sourceDshSessionId, cohubId: source.cohubId, turnId },
    ...(typeof source.contextTokens === 'number' && source.contextTokens > 0
      ? { contextTokens: source.contextTokens }
      : {}),
  }
}

/** Recent Cohub chats in this Space, for the one-click tree import picker. */
async function listExternalCohubChats() {
  const listed = await runCohub(['spaces', 'sessions', 'ls', '--json'], { timeoutMs: 45_000 })
  if (listed.code !== 0) {
    throw new Error(
      (listed.stderr || listed.stdout || 'could not list Cohub chats').trim().slice(-300),
    )
  }
  const parsed = parseJson(listed.stdout)
  const sessions = Array.isArray(parsed?.sessions) ? parsed.sessions : []
  return sessions
    .filter((item) => item && typeof item.id === 'string')
    .map((item) => ({
      id: item.id,
      title: String(item.title || 'Untitled chat'),
      updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : null,
      active: Boolean(item.activeTurn),
    }))
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    .slice(0, 40)
}

async function listCohubModels() {
  const listed = await runCohub(['models', 'ls', '--json'], { timeoutMs: 60_000 })
  if (listed.code !== 0) {
    throw new Error(
      (listed.stderr || listed.stdout || 'could not list Cohub models').trim().slice(-300),
    )
  }
  const parsed = parseJson(listed.stdout)
  const models = []
  const groups = parsed && typeof parsed === 'object' ? parsed : {}
  for (const [groupProvider, entries] of Object.entries(groups)) {
    if (!Array.isArray(entries)) continue
    for (const entry of entries) {
      if (!entry || typeof entry !== 'object') continue
      const meta = entry.model && typeof entry.model === 'object' ? entry.model : {}
      const id = String(entry.id || meta.id || '').trim()
      if (!id) continue
      const cost = meta.cost && typeof meta.cost === 'object' ? meta.cost : undefined
      const contextWindow = Number(meta.contextWindowLimit || meta.contextWindow)
      models.push({
        id,
        provider: String(entry.provider || groupProvider || 'cohub'),
        name: String(meta.name || id),
        ...(Number.isFinite(contextWindow) && contextWindow > 0 ? { contextWindow } : {}),
        reasoning: Boolean(meta.reasoning),
        ...(Array.isArray(meta.input)
          ? { input: meta.input.filter((item) => typeof item === 'string') }
          : {}),
        ...(cost
          ? {
              cost: Object.fromEntries(
                Object.entries(cost)
                  .filter(([, value]) => typeof value === 'number')
                  .map(([key, value]) => [key, value]),
              ),
            }
          : {}),
      })
    }
  }
  return models
}

async function getCohubChat(cohubId) {
  const got = await runCohub(['spaces', 'sessions', 'get', cohubId, '--json'], { timeoutMs: 30_000 })
  if (got.code !== 0) return null
  const parsed = parseJson(got.stdout)
  const chat = parsed?.session && typeof parsed.session.id === 'string' ? parsed.session : parsed
  return chat && typeof chat.id === 'string' ? chat : null
}

/**
 * Fork any existing Cohub chat into a new chat and register it as the main
 * session of a fresh Magic Hand tree. The source chat is never modified;
 * failures throw instead of silently creating an empty chat.
 */
async function importCohubChat(sourceCohubId, requestedTitle) {
  const source = await getCohubChat(sourceCohubId)
  if (!source) throw new Error(`Cohub chat ${sourceCohubId} was not found in this Space.`)
  const turnId = await lastSettledTurnId(sourceCohubId)
  if (!turnId) throw new Error('This Cohub chat has no settled turn to fork from yet.')
  const sourceTitle = String(source.title || '').trim() || 'Cohub chat'
  const title = (requestedTitle || `继续：${sourceTitle}`).trim().slice(0, 120) || '继续对话'
  const forked = await forkCohubChat(sourceCohubId, turnId, title)
  if (!forked.cohubId) {
    throw new Error(`Could not fork the Cohub chat: ${forked.detail || 'unknown error'}`)
  }
  const dshSessionId = `session-${randomUUID()}`
  mapping[dshSessionId] = {
    cohubId: forked.cohubId,
    title,
    forkedFrom: { cohubId: sourceCohubId, turnId },
  }
  saveMap()
  log('imported cohub chat', forked.cohubId, 'from', sourceCohubId, 'as', dshSessionId)
  return {
    dshSessionId,
    cohubId: forked.cohubId,
    title,
    source: { cohubId: sourceCohubId, title: sourceTitle, turnId },
  }
}

async function ensureCohubSession(dshSessionId, promptText, forkFromSessionId) {
  const existing = mapEntry(dshSessionId)
  if (existing) return { cohubId: existing.cohubId, fresh: false }
  const title = deriveTitle(promptText)
  let forked = null
  if (forkFromSessionId && forkFromSessionId !== dshSessionId) {
    try {
      forked = await forkCohubSession(String(forkFromSessionId), title)
    } catch (error) {
      log('native fork threw, falling back to a fresh chat:', String(error))
    }
  }
  if (forked) {
    mapping[dshSessionId] = {
      cohubId: forked.cohubId,
      title,
      forkedFrom: forked.forkedFrom,
      ...(typeof forked.contextTokens === 'number' && forked.contextTokens > 0
        ? { contextTokens: forked.contextTokens }
        : {}),
    }
    saveMap()
    log('created forked cohub chat', forked.cohubId, 'for', dshSessionId)
    return { cohubId: forked.cohubId, fresh: true }
  }
  const created = await runCohub(['spaces', 'sessions', 'create', '--json', title], {
    timeoutMs: 60_000,
  })
  const parsed = parseJson(created.stdout)
  const cohubId = parsed?.session?.id || parsed?.id
  if (created.code !== 0 || !cohubId) {
    throw new Error(
      `could not create a Cohub chat: ${(created.stderr || created.stdout).trim().slice(-300)}`,
    )
  }
  mapping[dshSessionId] = { cohubId, title }
  saveMap()
  log('created cohub chat', cohubId, 'for', dshSessionId)
  return { cohubId, fresh: true }
}

function startTail(dshSessionId, cohubId, startedAtMs) {
  const tail = spawn(COHUB, ['spaces', 'sessions', 'tail', cohubId, '--json'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  })
  tail.stderr.on('data', () => {})
  const blocks = new Map() // `${messageId}#${index}` -> block
  const emittedToolCalls = new Set()
  const lastAssistantText = new Map() // messageId -> text

  const flushAssistant = (messageId) => {
    const texts = []
    for (const [key, block] of blocks) {
      if (!key.startsWith(`${messageId}#`)) continue
      if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        texts.push(block.text)
      }
    }
    const text = texts.join('\n\n').trim()
    if (!text || lastAssistantText.get(messageId) === text) return
    lastAssistantText.set(messageId, text)
    emitEvent(dshSessionId, {
      type: 'assistant/message',
      data: { message: { content: [{ type: 'text', text }] } },
    })
  }

  const latestRationale = (messageId) => {
    const prefix = `${messageId}#`
    let latestThinking = ''
    let thinkingIndex = -1
    let latestText = ''
    let textIndex = -1
    for (const [key, block] of blocks) {
      if (!key.startsWith(prefix) || !block) continue
      const index = Number(key.slice(prefix.length).split('/')[0])
      if (!Number.isFinite(index)) continue
      if (block.type === 'thinking' && typeof block.thinking === 'string' && block.thinking.trim()) {
        if (index >= thinkingIndex) {
          latestThinking = block.thinking.trim()
          thinkingIndex = index
        }
      } else if (block.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        if (index >= textIndex) {
          latestText = block.text.trim()
          textIndex = index
        }
      }
    }
    return (latestThinking || latestText).replace(/\s+/g, ' ').slice(0, 800)
  }

  const emitToolCall = (key, block) => {
    if (!block || block.type !== 'tool_use' || emittedToolCalls.has(key)) return
    emittedToolCalls.add(key)
    const name = String(block.name || 'tool')
    const input = block.input && typeof block.input === 'object' ? block.input : {}
    const summary =
      typeof input.command === 'string'
        ? input.command
        : Object.keys(input).length
          ? JSON.stringify(input)
          : ''
    const messageId = key.split('#')[0]
    const reason = latestRationale(messageId)
    emitEvent(dshSessionId, {
      type: 'tool/call',
      data: {
        callId: String(block.id || key),
        name,
        arguments: summary || '{}',
        ...(reason ? { reason } : {}),
      },
    })
  }

  const compactAppendPaths = new Map() // messageId -> last append path for pathless compact patches
  const rl = readline.createInterface({ input: tail.stdout })
  rl.on('line', (line) => {
    const trimmed = line.trim()
    if (!trimmed || !trimmed.startsWith('{')) return
    let msg
    try {
      msg = JSON.parse(trimmed)
    } catch {
      return
    }
    const payload = msg.payload || {}
    // Ignore replayed patches from turns that finished before this one started.
    if (typeof msg.timestamp === 'number' && msg.timestamp < startedAtMs - 1500) return
    const messageId = String(payload.messageId || 'assistant')
    for (const op of payload.ops || []) {
      let p = typeof op?.p === 'string' ? op.p : ''
      let implicitAppend = false
      if (!p) {
        const previous = compactAppendPaths.get(messageId)
        if (!previous || typeof op?.v !== 'string') continue
        p = previous
        implicitAppend = true
      }
      const match = /^\/message\/content\/blocks\/(\d+)(\/.*)?$/.exec(p)
      if (!match) continue
      const index = match[1]
      const rest = match[2] || ''
      const key = `${messageId}#${index}`
      if (!rest) {
        if (implicitAppend) continue
        if (op.v && typeof op.v === 'object') {
          blocks.set(key, op.v)
          if (op.v.type === 'tool_use' && op.v._meta?.toolStatus === 'running') {
            emitToolCall(key, op.v)
          } else if (op.v.type === 'text') {
            flushAssistant(messageId)
          }
        } else if (op.v === undefined || op.v === null) {
          blocks.delete(key)
        }
        continue
      }
      const segs = rest.split('/').filter(Boolean)
      const block = blocks.get(key)
      if (!block) continue
      const operation = implicitAppend ? 'append' : op.o
      if (operation === 'append' || operation === 'add') {
        appendPath(block, segs, op.v)
        compactAppendPaths.set(messageId, p)
      } else {
        setPath(block, segs, op.v)
      }
      const leaf = segs[segs.length - 1]
      if (block.type === 'tool_use' && (leaf === 'toolStatus' || leaf === 'input')) {
        if (block._meta?.toolStatus === 'running') emitToolCall(key, block)
      } else if (block.type === 'text' && (leaf === 'text' || leaf === 'toolStatus')) {
        flushAssistant(messageId)
      }
    }
  })
  tail.on('error', () => {})
  return tail
}

// A task is one turn, not the chat total and not just the last tool-loop request.
function turnCost(turn, cohubId) {
  if (!turn?.id || isActiveTurn(turn) ||
      (turn.sourceSessionId && turn.sourceSessionId !== cohubId) ||
      (turn.sessionId && turn.sessionId !== cohubId)) return undefined
  const valid = (n) => Number.isFinite(n) && n >= 0
  let usd = turn.totalUsage?.cost?.total
  if (!valid(usd) && turn.finalUsageIsTotal === true) usd = turn.finalUsage?.cost?.total
  if (!valid(usd)) {
    const calls = Object.values(turn.meta?.metrics?.requests ?? {})
    if (!calls.length || calls.some((r) => r?.omitted || !valid(r?.usage?.cost?.total))) return undefined
    usd = calls.reduce((sum, r) => sum + r.usage.cost.total, 0)
  }
  return valid(usd) ? { turnId: turn.id, usd } : undefined
}

// Reuse the existing resume lookup. Send only the marked input, never the
// inherited transcript, and let the store require an unambiguous time match.
function historicalCosts(turns, cohubId) {
  const costs = []
  for (const turn of turns) {
    const cost = turnCost(turn, cohubId)
    if (!cost || !turn.startedAt || !turn.completedAt) continue
    const text = turn.userContent?.[0]?.text
    if (typeof text !== 'string' || !text.startsWith('[Magic Hand project map')) continue
    const input = text.split('\n\n---\n\nYou are a coding agent')[0]
    const task = input.lastIndexOf('\n--- USER TASK ---\n')
    const note = input.lastIndexOf('\n--- HUMAN NODE (at the marked position) ---\n')
    const prompt = note > task
      ? input.slice(note).split('\n').slice(2).join('\n').split('\n--- END HUMAN NODE ---')[0]
      : task >= 0 ? input.slice(task + '\n--- USER TASK ---\n'.length) : ''
    if (prompt.trim() && prompt.length <= 24000) {
      costs.push({ ...cost, prompt: prompt.trim(), startedAt: turn.startedAt, completedAt: turn.completedAt })
    }
  }
  return costs
}

function contextTokensFromTurn(turn) {
  const requests = turn?.meta?.metrics?.requests
  if (!requests || typeof requests !== 'object') return 0
  let latest = 0
  let latestAt = -Infinity
  let largest = 0
  for (const req of Object.values(requests)) {
    if (!req || typeof req !== 'object') continue
    const usage = req.usage
    if (!usage || typeof usage !== 'object') continue
    const tokens =
      (Number(usage.input) || 0) +
      (Number(usage.cacheRead) || 0) +
      (Number(usage.cacheWrite) || 0)
    if (!tokens) continue
    if (tokens > largest) largest = tokens
    const at = Number(req.startedAt || 0)
    if (at >= latestAt) {
      latestAt = at
      latest = tokens
    }
  }
  return Math.round(latest || largest || 0)
}

// Record first-request cache cost separately from the last context size.
// Prefer backend-reported identity (the runtime may have fallen back).
function turnRoutingInfo(turn, requested = {}) {
  const entries = Object.values(turn?.meta?.metrics?.requests ?? {})
    .filter((r) => r && typeof r === 'object')
    .sort((a, b) => Number(a.startedAt || 0) - Number(b.startedAt || 0))
  const first = entries[0]
  const last = entries.at(-1)
  const text = (...values) => values.find((v) => typeof v === 'string' && v.trim())?.trim()
  const lastModel = text(last?.model, turn.model, turn.meta?.model, requested.model)
  const lastProvider = text(last?.provider, turn.provider, turn.meta?.provider, requested.provider)
  const contextTokens = contextTokensFromTurn(turn)
  const result = {
    ...(lastModel ? { lastModel } : {}),
    ...(lastProvider ? { lastProvider } : {}),
    ...(contextTokens > 0 ? { contextTokens } : {}),
  }
  if (first?.usage && !first.omitted) {
    const usage = first.usage
    const count = (n) => Number.isFinite(n) && n >= 0 ? Math.round(n) : 0
    const input = count(usage.input)
    const cacheRead = count(usage.cacheRead)
    const cacheWrite = count(usage.cacheWrite)
    if (input + cacheRead + cacheWrite > 0) {
      result.firstRequest = {
        model: text(first.model, lastModel), provider: text(first.provider, lastProvider),
        input, cacheRead, cacheWrite,
        ...(Number.isFinite(first.firstTokenMs) ? { firstTokenMs: count(first.firstTokenMs) } : {}),
      }
    }
  }
  return result
}

/** Backfill legacy maps without delaying dispatch or overwriting a newer run. */
async function backfillContextTokens() {
  const pending = Object.entries(mapping).filter(
    ([, entry]) => entry && typeof entry.cohubId === 'string' &&
      (typeof entry.contextTokens !== 'number' || !entry.lastModel || !entry.lastProvider || !entry.lastTurnAt),
  )
  if (pending.length === 0) return
  let cursor = 0
  const worker = async () => {
    while (cursor < pending.length) {
      const [dshSessionId, entry] = pending[cursor]
      cursor += 1
      try {
        const listed = await runCohub(
          ['spaces', 'sessions', 'turns', 'ls', entry.cohubId, '--limit', '1', '--json'],
          { timeoutMs: 20_000 },
        )
        if (listed.code !== 0) continue
        const parsed = parseJson(listed.stdout)
        const turns = Array.isArray(parsed?.turns) ? parsed.turns : []
        const turn = turns.at(-1)
        if (!turn || isActiveTurn(turn) || mapping[dshSessionId] !== entry) continue
        // An imported chat may only contain inherited turns; its first real
        // task must still see the explicitly imported transcript.
        if (turn.sourceSessionId && turn.sourceSessionId !== entry.cohubId) continue
        const info = turnRoutingInfo(turn)
        const settled = Date.parse(turn.completedAt || '')
        if (Number.isFinite(settled)) info.lastTurnAt = new Date(settled).toISOString()
        if (Object.keys(info).length) updateMapEntry(dshSessionId, info)
      } catch {}
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(4, pending.length) }, () => worker()),
  )
}

function isActiveTurn(turn) {
  return ['running', 'queued', 'pending', 'in_progress'].includes(String(turn?.status || ''))
}

/** Find the turn created by this run (newer than the prompt start time). */
async function latestTurnAfter(cohubId, startedAtMs) {
  const listed = await runCohub(['spaces', 'sessions', 'turns', 'ls', cohubId, '--json'], {
    timeoutMs: 60_000,
  })
  if (listed.code !== 0) return null
  const parsed = parseJson(listed.stdout)
  const turns = Array.isArray(parsed?.turns) ? parsed.turns : []
  let best = null
  let bestAt = -Infinity
  for (const turn of turns) {
    if (!turn || typeof turn.id !== 'string') continue
    const at = Date.parse(String(turn.createdAt || ''))
    if (!Number.isFinite(at) || at < startedAtMs - 5_000) continue
    if (at >= bestAt) {
      best = turn
      bestAt = at
    }
  }
  return best
}

/**
 * A long turn can outlive the CLI `--wait` timeout while continuing in Cohub.
 * Poll until it settles so the node gets its real result instead of an error.
 */
async function waitForSettledTurn(cohubId, startedAtMs) {
  const deadline = Date.now() + RECOVERY_TIMEOUT_MS
  let latest = await latestTurnAfter(cohubId, startedAtMs)
  while (latest && isActiveTurn(latest) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, RECOVERY_POLL_MS))
    const refreshed = await latestTurnAfter(cohubId, startedAtMs)
    if (refreshed) latest = refreshed
  }
  return latest && !isActiveTurn(latest) ? latest : null
}

async function runTurn(dshSessionId, promptText, protocolText, forkFromSessionId, modelOptions = {}) {
  const startedAtMs = Date.now()
  let tail = null
  try {
    emitStatus(dshSessionId, 'running')
    emitEvent(dshSessionId, { type: 'turn/start', data: {} })
    emitEvent(dshSessionId, {
      type: 'user/message',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: promptText }] },
    })

    const { cohubId, fresh } = await ensureCohubSession(
      dshSessionId,
      promptText,
      forkFromSessionId,
    )
    const modelLabel =
      typeof modelOptions.model === 'string' && modelOptions.model.trim()
        ? modelOptions.model.trim()
        : MODEL_LABEL
    const protocol = protocolText.replace(/\{\{model\}\}/g, modelLabel)
    const outgoing =
      fresh && protocol
        ? `${promptText}\n\n---\n\n${protocol}`
        : promptText

    tail = startTail(dshSessionId, cohubId, startedAtMs)
    await new Promise((resolve) => setTimeout(resolve, 350))

    const promptArgs = [
      'spaces',
      'prompt',
      '--session',
      cohubId,
      '--wait',
      '--json',
      '--timeout',
      PROMPT_TIMEOUT,
    ]
    if (typeof modelOptions.provider === 'string' && modelOptions.provider.trim()) {
      promptArgs.push('--provider', modelOptions.provider.trim())
    }
    if (typeof modelOptions.model === 'string' && modelOptions.model.trim()) {
      promptArgs.push('--model', modelOptions.model.trim())
    }
    const promptProc = spawn(COHUB, promptArgs, {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    })
    active.set(dshSessionId, { child: promptProc, tail })
    promptProc.stdin.write(outgoing)
    promptProc.stdin.end()

    let stdout = ''
    let stderr = ''
    promptProc.stdout.setEncoding('utf8')
    promptProc.stderr.setEncoding('utf8')
    promptProc.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    promptProc.stderr.on('data', (chunk) => {
      stderr += chunk
    })

    const code = await new Promise((resolve) => {
      promptProc.on('error', () => resolve(1))
      promptProc.on('close', (c) => resolve(c ?? 1))
    })
    active.delete(dshSessionId)
    if (shuttingDown) return

    const parsed = parseJson(stdout)
    let turn = parsed?.turn ?? null
    if (!turn) {
      // The prompt wait timed out (or the CLI lost its stream) while the turn
      // may still be running in Cohub. Recover that turn before reporting an
      // error, keeping the tail alive so partial progress stays visible.
      try {
        turn = await waitForSettledTurn(cohubId, startedAtMs)
      } catch (error) {
        log('could not recover turn after prompt timeout:', String(error))
      }
    }
    try {
      tail.kill('SIGTERM')
    } catch {}
    if (shuttingDown) return

    if (turn) {
      const status = String(turn.status || '')
      // Remember the latest settled turn so a later fork can start from it
      // and inherit the real conversation history.
      if (
        typeof turn.id === 'string' &&
        turn.id &&
        !['running', 'queued', 'pending', 'in_progress'].includes(status)
      ) {
        const patch = { turnId: turn.id, lastTurnAt: new Date().toISOString() }
        if (typeof turn.sourceSessionId === 'string') patch.sourceSessionId = turn.sourceSessionId
        if (typeof turn.sourceTurnId === 'string') patch.sourceTurnId = turn.sourceTurnId
        const info = turnRoutingInfo(turn, modelOptions)
        // Missing metrics must not silently re-label the previous turn's data.
        patch.firstRequest = undefined
        Object.assign(patch, info)
        updateMapEntry(dshSessionId, patch)
      }
      // Recovery polling can see a previous turn in its clock-skew window.
      const cost = parsed?.turn || Date.parse(turn.createdAt) >= startedAtMs
        ? turnCost(turn, cohubId) : undefined
      const stopReason = String(turn.stopReason || '')
      const errorMessage = turn.errorMessage ? String(turn.errorMessage) : ''
      // `assistantText` is whitespace-collapsed by the API; the content
      // blocks keep real newlines, so prefer them when present.
      const contentText = Array.isArray(turn.assistantContent)
        ? turn.assistantContent
            .filter((block) => block && block.type === 'text' && typeof block.text === 'string')
            .map((block) => block.text)
            .join('\n\n')
        : ''
      const text = contentText || String(turn.assistantText ?? '')
      if (text.trim()) {
        emitEvent(dshSessionId, {
          type: 'assistant/message',
          data: { message: { content: [{ type: 'text', text }] } },
        })
      }
      if (status === 'completed' || (status !== 'error' && status !== 'failed' && status !== 'cancelled' && status !== 'aborted' && !errorMessage)) {
        emitEvent(dshSessionId, {
          type: 'turn/end',
          data: {
            cost,
            reason:
              stopReason === 'length'
                ? { kind: 'max-tokens' }
                : { kind: 'completed' },
          },
        })
      } else if (status === 'cancelled' || status === 'aborted') {
        emitEvent(dshSessionId, {
          type: 'turn/end',
          data: { cost, reason: { kind: 'aborted', reason: { kind: status } } },
        })
      } else {
        emitEvent(dshSessionId, {
          type: 'turn/end',
          data: {
            cost,
            reason: {
              kind: 'error',
              error: { message: errorMessage || `Cohub turn ended with ${status || 'error'}.` },
            },
          },
        })
      }
    } else {
      const detail = (parsed?.error?.message || stderr || stdout || '').trim().slice(-400)
      emitEvent(dshSessionId, {
        type: 'turn/end',
        data: {
          reason: {
            kind: 'error',
            error: { message: detail || `Cohub prompt failed (exit ${code}).` },
          },
        },
      })
    }
    emitStatus(dshSessionId, 'idle')
  } catch (error) {
    active.delete(dshSessionId)
    if (tail) {
      try {
        tail.kill('SIGTERM')
      } catch {}
    }
    if (shuttingDown) return
    emitEvent(dshSessionId, {
      type: 'turn/end',
      data: { reason: { kind: 'error', error: { message: String(error?.message || error) } } },
    })
    emitStatus(dshSessionId, 'idle')
  }
}

// ---------------------------------------------------------------- JSON-RPC
let protocolText = ''
let patchPath = ''
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--patch' && argv[i + 1]) patchPath = argv[i + 1]
}

const rl = readline.createInterface({ input: process.stdin })
void backfillContextTokens().catch(() => {})
rl.on('line', async (line) => {
  const trimmed = line.trim()
  if (!trimmed) return
  let msg
  try {
    msg = JSON.parse(trimmed)
  } catch {
    return
  }
  const { id, method, params = {} } = msg
  if (!method) return

  if (method === 'initialize') {
    protocolText = readPatch(patchPath)
    respond(id, {
      serverInfo: {
        name: 'cohub-bridge',
        version: '0.1.0',
        spaceId: process.env.COHUB_SPACE_ID || null,
      },
    })
    return
  }

  if (method === 'session/prompt') {
    const sessionId = String(params.sessionId || '')
    const text = (params.contentBlocks || [])
      .filter((block) => block && block.type === 'text')
      .map((block) => String(block.text ?? ''))
      .join('\n\n')
    const messageId = `cohub-${randomUUID()}`
    const forkFromSessionId = params.forkFromSessionId
      ? String(params.forkFromSessionId)
      : ''
    const modelOptions = {
      model: typeof params.model === 'string' ? params.model.trim() : '',
      provider: typeof params.provider === 'string' ? params.provider.trim() : '',
    }
    respond(id, { messageId })
    if (active.has(sessionId)) {
      emitEvent(sessionId, {
        type: 'turn/end',
        data: {
          reason: {
            kind: 'error',
            error: { message: 'A turn is already running in this Cohub chat.' },
          },
        },
      })
      emitStatus(sessionId, 'idle')
      return
    }
    runTurn(sessionId, text, protocolText, forkFromSessionId, modelOptions)
    return
  }

  if (method === 'session/resume') {
    const sessionId = String(params.sessionId || '')
    const entry = mapEntry(sessionId)
    const cohubId = entry?.cohubId
    if (!cohubId) {
      fail(id, -32000, `No Cohub chat is mapped to ${sessionId}.`)
      return
    }
    const result = await runCohub(['spaces', 'sessions', 'get', cohubId, '--json'], {
      timeoutMs: 30_000,
    })
    if (result.code !== 0) {
      fail(id, -32000, `Cohub chat ${cohubId} is not available in this Space.`)
      return
    }
    // A turn left running server-side after a local restart would collide with
    // the resumed prompt. Report the session as unavailable so Magic Hand forks
    // from the latest settled turn with the preserved progress instead.
    const turns = await runCohub(['spaces', 'sessions', 'turns', 'ls', cohubId, '--json'], {
      timeoutMs: 30_000,
    })
    let costs = []
    if (turns.code === 0) {
      const parsedTurns = parseJson(turns.stdout)
      const listed = Array.isArray(parsedTurns?.turns) ? parsedTurns.turns : []
      costs = historicalCosts(listed, cohubId)
      const busy = listed.some((turn) =>
        ['running', 'queued', 'pending', 'in_progress'].includes(String(turn?.status || '')),
      )
      if (busy) {
        fail(
          id,
          -32000,
          `Cohub chat ${cohubId} still has an active turn after restart; fork a new chat instead.`,
        )
        return
      }
    }
    respond(id, { sessionId, cohubId, costs })
    return
  }

  if (method === 'model/list') {
    listCohubModels()
      .then((models) => respond(id, { models }))
      .catch((error) => fail(id, -32000, String(error?.message || error)))
    return
  }

  if (method === 'session/listExternal') {
    listExternalCohubChats()
      .then((sessions) => respond(id, { sessions }))
      .catch((error) => fail(id, -32000, String(error?.message || error)))
    return
  }

  if (method === 'session/import') {
    const cohubId = String(params.cohubId || params.chatId || '').trim()
    if (!cohubId) {
      fail(id, -32602, 'cohubId is required.')
      return
    }
    const title = typeof params.title === 'string' ? params.title.trim() : ''
    importCohubChat(cohubId, title)
      .then((result) => respond(id, result))
      .catch((error) => fail(id, -32000, String(error?.message || error)))
    return
  }

  if (method === 'shutdown') {
    respond(id, {})
    shuttingDown = true
    for (const job of active.values()) {
      try {
        job.child.kill('SIGTERM')
      } catch {}
      try {
        job.tail.kill('SIGTERM')
      } catch {}
    }
    setTimeout(() => process.exit(0), 50)
    return
  }

  fail(id, -32601, `Method not found: ${method}`)
})

rl.on('close', () => {
  shuttingDown = true
  for (const job of active.values()) {
    try {
      job.child.kill('SIGTERM')
    } catch {}
    try {
      job.tail.kill('SIGTERM')
    } catch {}
  }
  process.exit(0)
})
