import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addCatalogItemToBoard,
  addUiBoard,
  createSeededStore,
  normalizeUiLabStore,
  removeBoardItem,
  moveBoardItem,
  removeUiBoard,
  selectUiBoard,
  updateUiBoardInStore,
} from '../uilab/boards'
import { loadUiCatalog, normalizeCatalog } from '../uilab/catalog'
import { clampUiScale, DEFAULT_UI_SCALE, parseStoredUiScale, stepUiScale } from '../uilab/scale'
import {
  applyUiLabAgentReply,
  buildUiLabAgentPrompt,
  parseUiLabAgentReply,
} from '../uilab/prompt'

const catalog = loadUiCatalog()

describe('UILab catalog + boards', () => {
  it('loads the synced external catalog and seeds the first showcase board', () => {
    expect(catalog.repo).toBe('wohaoshuai/ui-component-skill')
    expect(catalog.components.length).toBeGreaterThanOrEqual(7)
    expect(catalog.baseCss).toContain('--archive-ease')
    for (const component of catalog.components) {
      expect(component.preview.html.length).toBeGreaterThan(40)
      expect(component.preview.css.length).toBeGreaterThan(40)
      expect(component.id).toMatch(/^[a-z0-9][a-z0-9-_]*$/)
    }
    const seed = createSeededStore(catalog)
    expect(seed.boards).toHaveLength(1)
    expect(seed.activeBoardId).toBe(seed.boards[0].id)
    expect(seed.boards[0].title).toContain('Magic Hand')
    expect(seed.boards[0].items.map((item) => item.componentId)).toEqual(
      catalog.components.map((component) => component.id),
    )
    expect(seed.boards[0].items.every((item) => item.kind === 'catalog')).toBe(true)
    expect(seed.boards[0].items[0]).toMatchObject({ x: 0, y: 0 })
    expect(seed.boards[0].items[1]).toMatchObject({ x: 560, y: 0 })
    expect(seed.boards[0].items[2]).toMatchObject({ x: 0, y: 400 })
  })

  it('normalizes stores defensively and refreshes catalog references', () => {
    const seed = createSeededStore(catalog)
    const raw = JSON.parse(JSON.stringify(seed)) as typeof seed
    const item = raw.boards[0].items[0]
    item.title = 'stale title'
    item.preview = { html: '<p>old</p>', css: '' }
    const normalized = normalizeUiLabStore(raw, catalog)
    expect(normalized.boards[0].items[0].title).toBe(catalog.components[0].name)
    expect(normalized.boards[0].items[0].preview.html).toBe(catalog.components[0].preview.html)
    expect(normalizeUiLabStore(null, catalog).boards).toHaveLength(1)
    expect(normalizeUiLabStore({ boards: [], activeBoardId: 'x' }, catalog).boards[0].id).toBe('lab_magic_hand_highlights')
    expect(normalizeUiLabStore({ boards: [{ id: 'b1', title: 'B1', items: [{ componentId: 'missing' }, 'bad'] }], activeBoardId: 'nope' }, catalog).activeBoardId).toBe('b1')
  })

  it('creates multiple boards, switches, adds/removes items and protects the last board', () => {
    const seed = createSeededStore(catalog)
    const created = addUiBoard(seed)
    expect(created.store.boards).toHaveLength(2)
    expect(created.store.activeBoardId).toBe(created.board.id)
    expect(created.board.items).toEqual([])
    const switched = selectUiBoard(created.store, seed.activeBoardId)
    expect(switched.activeBoardId).toBe(seed.activeBoardId)

    const active = switched.boards.find((board) => board.id === switched.activeBoardId)!
    const added = addCatalogItemToBoard(active, catalog, 'curved-connector', 'board note')
    expect(added.item).toMatchObject({ kind: 'catalog', componentId: 'curved-connector', caption: 'board note' })
    expect(added.board.items).toHaveLength(active.items.length + 1)
    expect(added.board.revision).toBe(active.revision + 1)
    const updatedStore = updateUiBoardInStore(switched, added.board)
    expect(updatedStore.boards.find((board) => board.id === active.id)?.items).toHaveLength(active.items.length + 1)

    expect(typeof added.item.x).toBe('number')
    expect(typeof added.item.y).toBe('number')
    const moved = moveBoardItem(added.board, added.item.id, 123.456, -42.2)
    expect(moved.items.find((item) => item.id === added.item.id)).toMatchObject({ x: 123.46, y: -42.2 })
    const removed = removeBoardItem(added.board, added.item.id)
    expect(removed.items).toHaveLength(active.items.length)
    expect(() => addCatalogItemToBoard(active, catalog, 'not-real')).toThrow(/未知组件/)
    expect(() => removeUiBoard(seed, seed.activeBoardId)).toThrow(/至少保留一个/)
    const afterDelete = removeUiBoard(created.store, created.board.id)
    expect(afterDelete.boards).toHaveLength(1)
    expect(afterDelete.activeBoardId).toBe(seed.activeBoardId)
  })

  it('keeps the repo snapshot synced and compact', () => {
    const snapshot = JSON.parse(fs.readFileSync(path.resolve('uilab/data/catalog.json'), 'utf8'))
    expect(normalizeCatalog(snapshot)).not.toBeNull()
    const external = path.resolve('..', 'ui-component-skill', 'catalog.json')
    if (fs.existsSync(external)) {
      const externalCatalog = JSON.parse(fs.readFileSync(external, 'utf8'))
      expect(snapshot.components.map((c: { id: string }) => c.id)).toEqual(
        externalCatalog.components.map((c: { id: string }) => c.id),
      )
    }
  })
})

describe('UILab exposure in Magic Hand navigation', () => {
  it('links /UILab from both desktop top bar and mobile tabs', () => {
    const desktop = fs.readFileSync(path.resolve('src/components/TopBar.tsx'), 'utf8')
    const mobile = fs.readFileSync(path.resolve('src/components/MobileForest.tsx'), 'utf8')
    expect(desktop).toContain('href="/UILab"')
    expect(desktop).toContain('link-button--uilab')
    expect(mobile).toContain('href="/UILab"')
    expect(mobile).toContain('mobile-tab--uilab')
    expect(desktop).toContain('Open UI Lab in a new tab')
    expect(mobile).toContain('Open UI Lab in a new tab')
  })
})

describe('UILab settings scale', () => {
  it('defaults to 130% and clamps/parses stored scale values', () => {
    expect(DEFAULT_UI_SCALE).toBe(1.3)
    expect(clampUiScale(9)).toBe(1.6)
    expect(clampUiScale(0.1)).toBe(0.7)
    expect(clampUiScale(Number.NaN)).toBe(1.3)
    expect(parseStoredUiScale(null)).toBeNull()
    expect(parseStoredUiScale('bad')).toBeNull()
    expect(parseStoredUiScale('1.2')).toBe(1.2)
    expect(stepUiScale(1.3, 1)).toBe(1.4)
    expect(stepUiScale(1.3, -1)).toBe(1.2)
  })
})

describe('UILab agent prompt + reply', () => {
  it('builds a prompt with board, catalog copies and output rules', () => {
    const board = createSeededStore(catalog).boards[0]
    const prompt = buildUiLabAgentPrompt(board, catalog, '重组卡片和连线')
    expect(prompt).toContain('magic-uilab')
    expect(prompt).toContain(board.title)
    expect(prompt).toContain('重组卡片和连线')
    expect(prompt).toContain('wohaoshuai/ui-component-skill')
    expect(prompt).toContain('task-summary-card')
    expect(prompt).toContain('curved-connector')
    expect(prompt.length).toBeLessThan(120_000)
    expect(() => buildUiLabAgentPrompt(board, catalog, '   ')).toThrow(/请输入/)
  })

  it('parses fenced magic-uilab replies and applies catalog/custom additions', () => {
    const board = createSeededStore(catalog).boards[0]
    const removeId = board.items[1].id
    const reply = parseUiLabAgentReply(`\`\`\`magic-uilab
{
  "title": "Recomposed Board",
  "subtitle": "A curated mix",
  "remove": ["${removeId}"],
  "add": [
    { "componentId": "task-summary-card", "caption": "placed again" },
    {
      "kind": "component",
      "title": "Curved Summary Row",
      "description": "Mixes the card and bloom link.",
      "tags": ["composed"],
      "tokens": ["--archive-ease", "--highlight"],
      "preview": { "html": "<div class=\\"row\\">Mixed</div>", "css": ".row{padding:8px}" }
    },
    {
      "kind": "demo",
      "title": "Launch Demo Page",
      "description": "A tiny html demo.",
      "preview": { "html": "<main>Demo</main>", "css": "main{padding:12px}" }
    }
  ]
}
\`\`\`
\`\`\`magic-meta
intent: 重组 board
outcome: 添加了新卡片与 demo
\`\`\``)
    expect(reply).not.toBeNull()
    expect(reply!.summary).toBe('添加了新卡片与 demo')
    const applied = applyUiLabAgentReply(board, reply!, catalog, { prompt: '重组卡片和连线', summary: reply!.summary })
    expect(applied.addedCount).toBe(3)
    expect(applied.removedCount).toBe(1)
    expect(applied.board.title).toBe('Recomposed Board')
    expect(applied.board.subtitle).toBe('A curated mix')
    expect(applied.board.revision).toBe(board.revision + 1)
    expect(applied.board.lastAgent?.summary).toBe('添加了新卡片与 demo')
    expect(applied.board.items.some((item) => item.id === removeId)).toBe(false)
    expect(applied.board.items.every((item) => typeof item.x === 'number' && typeof item.y === 'number')).toBe(true)
    const composed = applied.board.items.find((item) => item.title === 'Curved Summary Row')
    expect(composed).toMatchObject({ kind: 'component', category: 'Composed' })
    expect(composed?.preview.html).toContain('Mixed')
    const demo = applied.board.items.find((item) => item.title === 'Launch Demo Page')
    expect(demo).toMatchObject({ kind: 'demo', category: 'HTML Demo' })
    const catalogItem = applied.board.items.filter((item) => item.componentId === 'task-summary-card')
    expect(catalogItem.some((item) => item.caption === 'placed again')).toBe(true)
  })

  it('accepts raw JSON, full items replacement and rejects invalid agent output', () => {
    const board = createSeededStore(catalog).boards[0]
    const flat = parseUiLabAgentReply(JSON.stringify({
      items: [{ componentId: 'curved-connector', caption: 'only one' }],
    }))
    expect(flat).not.toBeNull()
    const applied = applyUiLabAgentReply(board, flat!, catalog, { prompt: '重置' })
    expect(applied.board.items).toHaveLength(1)
    expect(applied.board.items[0].componentId).toBe('curved-connector')
    expect(parseUiLabAgentReply('not json at all')).toBeNull()

    const unknown = parseUiLabAgentReply('```magic-uilab\n{"add":[{"componentId":"missing"}]}\n```')
    expect(unknown).not.toBeNull()
    expect(() => applyUiLabAgentReply(board, unknown!, catalog, { prompt: 'x' })).toThrow(/未知组件/)

    const tooBig = parseUiLabAgentReply(JSON.stringify({
      add: [{ kind: 'component', title: 'Huge', preview: { html: 'x'.repeat(40001), css: '' } }],
    }))
    expect(tooBig).not.toBeNull()
    expect(() => applyUiLabAgentReply(board, tooBig!, catalog, { prompt: 'x' })).toThrow(/too large|preview/)

    const noTitle = parseUiLabAgentReply(JSON.stringify({
      add: [{ kind: 'component', preview: { html: '<b>x</b>', css: '' } }],
    }))
    expect(noTitle).not.toBeNull()
    expect(() => applyUiLabAgentReply(board, noTitle!, catalog, { prompt: 'x' })).toThrow(/title/)
  })
})
