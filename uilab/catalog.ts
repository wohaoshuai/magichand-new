import rawCatalog from './data/catalog.json'
import type { UiCatalog, UiComponentDef, UiPreview } from './types'

export const MAX_COMPONENTS = 40
export const MAX_PREVIEW_HTML = 60_000
export const MAX_PREVIEW_CSS = 30_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asText(value: unknown, max: number): string {
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function asList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(value)) return []
  const list: string[] = []
  for (const entry of value) {
    const item = asText(entry, maxLength)
    if (item && !list.includes(item)) list.push(item)
    if (list.length >= maxItems) break
  }
  return list
}

export function normalizePreview(raw: unknown): UiPreview | null {
  if (!isRecord(raw)) return null
  const html = typeof raw.html === 'string' ? raw.html : ''
  const css = typeof raw.css === 'string' ? raw.css : ''
  if (!html.trim()) return null
  if (html.length > MAX_PREVIEW_HTML || css.length > MAX_PREVIEW_CSS) return null
  return { html, css }
}

function normalizeComponent(raw: unknown): UiComponentDef | null {
  if (!isRecord(raw)) return null
  const id = asText(raw.id, 48)
  if (!/^[a-z0-9][a-z0-9-_]*$/.test(id)) return null
  const preview = normalizePreview(raw.preview)
  if (!preview) return null
  const name = asText(raw.name, 100) || id
  return {
    id,
    name,
    category: asText(raw.category, 40) || 'Components',
    tagline: asText(raw.tagline, 180),
    description: asText(raw.description, 1000),
    tags: asList(raw.tags, 12, 32),
    tokens: asList(raw.tokens, 16, 48),
    source: asText(raw.source, 240),
    notes: asList(raw.notes, 8, 320),
    preview,
  }
}

export function normalizeCatalog(raw: unknown): UiCatalog | null {
  if (!isRecord(raw)) return null
  if (!Array.isArray(raw.components)) return null
  const components: UiComponentDef[] = []
  const seen = new Set<string>()
  for (const entry of raw.components.slice(0, MAX_COMPONENTS)) {
    const component = normalizeComponent(entry)
    if (!component || seen.has(component.id)) continue
    seen.add(component.id)
    components.push(component)
  }
  if (components.length === 0) return null
  return {
    schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 1,
    name: asText(raw.name, 120) || 'UI Component Skill',
    repo: asText(raw.repo, 160) || 'wohaoshuai/ui-component-skill',
    description: asText(raw.description, 600),
    updatedAt: asText(raw.updatedAt, 40),
    baseCss: typeof raw.baseCss === 'string' ? raw.baseCss.slice(0, 40_000) : '',
    components,
  }
}

const fallbackCatalog: UiCatalog = {
  schemaVersion: 1,
  name: 'UI Component Skill',
  repo: 'wohaoshuai/ui-component-skill',
  description: 'Run npm run uilab:sync to refresh the external component catalog.',
  updatedAt: '',
  baseCss: '',
  components: [],
}

const bundledCatalog = normalizeCatalog(rawCatalog) ?? fallbackCatalog

/** The catalog snapshot bundled at build time from ui-component-skill. */
export function loadUiCatalog(): UiCatalog {
  return bundledCatalog
}
