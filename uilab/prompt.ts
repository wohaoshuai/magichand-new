import { nextCanvasPosition } from './layout'
import {
  MAX_BOARD_ITEMS,
  asUiText,
  normalizeUiItem,
  uiNowIso,
  type NormalizeItemOptions,
} from './boards'
import type {
  UiBoardItem,
  UiCatalog,
  UiLabAgentOutput,
  UiLabAgentReply,
  UiLabBoard,
} from './types'

export const UILAB_PROMPT_MAX_CHARS = 120_000

interface FenceBlock {
  info: string
  body: string
}

function readFenceBlocks(source: string): FenceBlock[] {
  const lines = source.split(/\r?\n/)
  const blocks: FenceBlock[] = []
  for (let index = 0; index < lines.length; index += 1) {
    const open = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[index] ?? '')
    if (!open) continue
    const marker = open[1] ?? '```'
    const info = (open[2] ?? '').trim()
    const body: string[] = []
    let cursor = index + 1
    let closed = false
    while (cursor < lines.length) {
      const line = lines[cursor] ?? ''
      if (new RegExp(`^ {0,3}${marker[0]}{3,}\\s*$`).test(line)) {
        closed = true
        break
      }
      body.push(line)
      cursor += 1
    }
    if (closed) {
      blocks.push({ info, body: body.join('\n') })
      index = cursor
    }
  }
  return blocks
}

function parseMetaSummary(body: string): string | undefined {
  let intent: string | undefined
  let outcome: string | undefined
  for (const line of body.split(/\r?\n/)) {
    const match = /^(?:[-*]\s*)?(intent|outcome)\s*[:：]\s*(.+)$/i.exec(line.trim())
    if (!match) continue
    const value = typeof match[2] === 'string' ? match[2].trim().slice(0, 400) : ''
    if (!value) continue
    if (match[1]?.toLowerCase() === 'intent' && !intent) intent = value
    if (match[1]?.toLowerCase() === 'outcome' && !outcome) outcome = value
  }
  return outcome ?? intent
}

function parseJsonCandidate(text: string): unknown {
  const trimmed = text.trim()
  if (!trimmed) return null
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    try {
      return JSON.parse(trimmed.slice(start, end + 1))
    } catch {
      return null
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function toOutput(candidate: unknown): UiLabAgentOutput | null {
  if (!isRecord(candidate)) return null
  const source = isRecord(candidate.board) ? candidate.board : candidate
  const add = Array.isArray(source.add) ? source.add : undefined
  const remove = Array.isArray(source.remove)
    ? source.remove.filter((id): id is string => typeof id === 'string' && Boolean(id.trim()))
    : undefined
  const items = Array.isArray(source.items) ? source.items : undefined
  const title = typeof source.title === 'string' ? source.title : undefined
  const subtitle = typeof source.subtitle === 'string' ? source.subtitle : undefined
  if (!add && !remove && !items && title === undefined && subtitle === undefined) return null
  return {
    ...(title !== undefined ? { title } : {}),
    ...(subtitle !== undefined ? { subtitle } : {}),
    ...(add ? { add } : {}),
    ...(remove ? { remove } : {}),
    ...(items ? { items } : {}),
  }
}

/** Parse a UILab agent reply: magic-uilab fence first, then JSON fences / raw JSON. */
export function parseUiLabAgentReply(raw: string): UiLabAgentReply | null {
  const source = typeof raw === 'string' ? raw : ''
  const blocks = readFenceBlocks(source)
  let summary: string | undefined
  for (const block of blocks) {
    if (/^magic-meta(?:\s|$)/i.test(block.info)) {
      summary = parseMetaSummary(block.body) ?? summary
    }
  }
  const tryBlock = (block: FenceBlock): UiLabAgentReply | null => {
    const output = toOutput(parseJsonCandidate(block.body))
    if (!output) return null
    const blockSummary = parseMetaSummary(block.body) ?? summary
    return { output, ...(blockSummary ? { summary: blockSummary } : {}) }
  }
  for (const pattern of [/^magic-uilab(?:\s|$)/i, /^uilab(?:\s|$)/i, /^jsonc?(?:\s|$)/i]) {
    for (const block of blocks) {
      if (!pattern.test(block.info)) continue
      const parsed = tryBlock(block)
      if (parsed) return parsed
    }
  }
  for (const block of blocks) {
    if (block.info) continue
    const parsed = tryBlock(block)
    if (parsed) return parsed
  }
  const direct = toOutput(parseJsonCandidate(source))
  if (direct) return { output: direct, ...(summary ? { summary } : {}) }
  return null
}

function boardPromptSummary(board: UiLabBoard): Record<string, unknown> {
  return {
    id: board.id,
    title: board.title,
    subtitle: board.subtitle,
    revision: board.revision,
    items: board.items.map((item) => ({
      id: item.id,
      kind: item.kind,
      ...(item.componentId ? { componentId: item.componentId } : {}),
      title: item.title,
      description: item.description.slice(0, 240),
      ...(item.caption ? { caption: item.caption } : {}),
    })),
  }
}

function catalogPromptPayload(catalog: UiCatalog): Record<string, unknown> {
  return {
    name: catalog.name,
    repo: catalog.repo,
    description: catalog.description,
    baseCss: catalog.baseCss,
    components: catalog.components.map((component) => ({
      id: component.id,
      name: component.name,
      category: component.category,
      tagline: component.tagline,
      description: component.description,
      tags: component.tags,
      tokens: component.tokens,
      source: component.source,
      notes: component.notes,
      preview: component.preview,
    })),
  }
}

const PROMPT_RULES = `输出要求：
1. 只输出一个 fenced magic-uilab 块（一个合法 JSON 对象，不要注释），之后附上 magic-meta 围栏（intent / outcome，简洁中文），不要输出其他解释文字。
2. JSON 顶层字段：title / subtitle（仅在用户要求改名时提供）、add（要新增的 item 数组）、remove（要移除的现有 item id 字符串数组）。不要改动未 remove 的现有 item。
3. add 条目的三种写法：
   - 复用 catalog 组件：{ "componentId": "<catalog id>", "caption": "可选说明" }。只使用 catalog 中真实存在的 id。
   - 重新组合的新 Component：{ "kind": "component", "title": "...", "description": "...", "tags": ["..."], "tokens": ["..."], "preview": { "html": "...", "css": "..." } }。
   - 新的 HTML demo 页面：{ "kind": "demo", "title": "...", "description": "...", "preview": { "html": "...", "css": "..." } }。
4. 新 Component / demo 的 preview.html + preview.css 必须自包含：不引用任何外部网络资源（图片、字体、CDN、iframe 外链），直接使用 catalog.baseCss 提供的 Magic Hand CSS 变量（--ink / --paper / --surface-rgb / --ink-rgb / --highlight / --live / --archive-ease 等）；交互过渡优先 --archive-ease。preview.html <= 40000 字符，preview.css <= 20000 字符；整个 board 最多 30 个 item。
5. 优先用 componentId 复用 catalog 组件；只有用户要求重组、改造或做 HTML demo 时才写新的 HTML/CSS。现有 item 的完整代码不在 prompt 里，不要假装重写它们。
6. 可以自由组合 catalog 里的设计语言，但保持 Magic Hand 的视觉约束：暖纸色/墨色、hairline、黄色高亮焦点环、克制的状态点、统一的缓动曲线。`

/** Build the Magic Hand Agent prompt to add/compose components on a UILab board. */
export function buildUiLabAgentPrompt(board: UiLabBoard, catalog: UiCatalog, instruction: string): string {
  const trimmed = instruction.trim()
  if (!trimmed) throw new Error('请输入想让 Agent 如何整理这个 board。')
  const prompt = `编辑 UILab 组件陈列 board「${board.title}」。

\`\`\`text
你是 Magic Hand 的 UILab 界面策展 agent。不要调用工具，不要修改任何项目文件，只根据用户指令返回当前 board 的更新 JSON。

当前 board（未 remove 的 items 会原样保留）：
${JSON.stringify(boardPromptSummary(board))}

外部组件库 catalog（真实组件数据，来自 ${catalog.repo}）：
${JSON.stringify(catalogPromptPayload(catalog))}

用户指令：
${trimmed}

${PROMPT_RULES}
\`\`\``
  if (prompt.length > UILAB_PROMPT_MAX_CHARS) {
    throw new Error(
      `Board、组件库或指令内容过长（${prompt.length} 字符），超过发送上限 ${UILAB_PROMPT_MAX_CHARS}。请精简指令后重试。`,
    )
  }
  return prompt
}

function normalizeAgentEntry(entry: unknown, catalog: UiCatalog, index: number): UiBoardItem {
  const options: NormalizeItemOptions = { strict: true }
  const item = normalizeUiItem(entry, catalog, options)
  if (!item) throw new Error(`add[${index}] 无法解析`)
  return item
}

export interface ApplyUiLabAgentResult {
  board: UiLabBoard
  addedCount: number
  removedCount: number
}

/** Apply parsed agent output to a board; throws a user-facing Error on invalid entries. */
export function applyUiLabAgentReply(
  current: UiLabBoard,
  reply: UiLabAgentReply,
  catalog: UiCatalog,
  note: { prompt: string; summary?: string; at?: string },
): ApplyUiLabAgentResult {
  const output = reply.output
  const now = note.at ?? uiNowIso()
  let items = [...current.items]
  let addedCount = 0
  let removedCount = 0

  if (output.items) {
    if (output.items.length > MAX_BOARD_ITEMS) throw new Error(`一个 board 最多 ${MAX_BOARD_ITEMS} 个 item。`)
    const next: UiBoardItem[] = []
    const ids = new Set<string>()
    output.items.forEach((entry, index) => {
      const item = normalizeAgentEntry(entry, catalog, index)
      if (ids.has(item.id)) item.id = `${item.id}-${index + 1}`
      if (item.x === undefined || item.y === undefined) {
        const position = nextCanvasPosition(next)
        item.x = position.x
        item.y = position.y
      }
      ids.add(item.id)
      next.push(item)
    })
    removedCount = current.items.filter((old) => !next.some((item) => item.id === old.id)).length
    addedCount = next.filter((item) => !current.items.some((old) => old.id === item.id)).length
    items = next
  } else {
    if (output.remove && output.remove.length > 0) {
      const removeIds = new Set(output.remove.map((id) => id.trim()).filter(Boolean))
      const before = items.length
      items = items.filter((item) => !removeIds.has(item.id))
      removedCount = before - items.length
    }
    if (output.add && output.add.length > 0) {
      if (items.length + output.add.length > MAX_BOARD_ITEMS) {
        throw new Error(`一个 board 最多 ${MAX_BOARD_ITEMS} 个 item（当前 ${items.length}，尝试新增 ${output.add.length}）。`)
      }
      const ids = new Set(items.map((item) => item.id))
      output.add.forEach((entry, index) => {
        const item = normalizeAgentEntry(entry, catalog, index)
        if (ids.has(item.id)) {
          let suffix = 2
          let nextId = `${item.id}-${suffix}`
          while (ids.has(nextId)) {
            suffix += 1
            nextId = `${item.id}-${suffix}`
          }
          item.id = nextId
        }
        if (item.x === undefined || item.y === undefined) {
          const position = nextCanvasPosition(items)
          item.x = position.x
          item.y = position.y
        }
        ids.add(item.id)
        items.push(item)
        addedCount += 1
      })
    }
  }

  const nextTitle = output.title !== undefined
    ? (asUiText(output.title, 120) || current.title)
    : current.title
  const nextSubtitle = output.subtitle !== undefined
    ? asUiText(output.subtitle, 200)
    : current.subtitle
  const summary = asUiText(note.summary ?? reply.summary, 400) || '已更新 Board'
  return {
    board: {
      ...current,
      title: nextTitle,
      subtitle: nextSubtitle,
      items,
      updatedAt: now,
      revision: current.revision + 1,
      lastAgent: {
        prompt: asUiText(note.prompt, 4000),
        summary,
        at: now,
      },
    },
    addedCount,
    removedCount,
  }
}
