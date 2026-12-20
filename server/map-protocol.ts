import type { TableArtifact } from '../shared/types'
import { clip } from '../shared/title'

export interface ParsedMapResult {
  /** Assistant text with the Magic Hand metadata and lifted table blocks removed. */
  text: string
  intent?: string
  outcome?: string
  artifacts: TableArtifact[]
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/
const HOUSEKEEPING = /^(?:[-*]\s*)?(intent|outcome)\s*[:：]\s*(.+)$/i

function cleanInline(value: string): string {
  return value
    .replace(/\\\|/g, '|')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(?<!\w)[*_]([^*_]+)[*_](?!\w)/g, '$1')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tableCells(line: string): string[] {
  let body = line.trim()
  if (body.startsWith('|')) body = body.slice(1)
  if (body.endsWith('|') && !body.endsWith('\\|')) body = body.slice(0, -1)
  return body.split(/(?<!\\)\|/).map(cleanInline)
}

function isSeparator(line: string): boolean {
  if (!line.includes('|')) return false
  const cells = tableCells(line)
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s/g, '')))
}

function extractTables(source: string): { title: string | null; artifact: TableArtifact }[] {
  const lines = source.split(/\r?\n/)
  const tables: { title: string | null; artifact: TableArtifact }[] = []
  let title: string | null = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    if (!line?.trim()) continue
    const titleMatch = /^(?:title|heading)\s*[:：]\s*(.+)$/i.exec(line.trim())
    if (titleMatch) {
      title = title || clip(titleMatch[1].trim(), 120)
      continue
    }
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(line.trim())
    if (headingMatch) {
      title = title || clip(headingMatch[1].trim(), 120)
      continue
    }
    if (!line.includes('|') || index + 1 >= lines.length || !isSeparator(lines[index + 1] ?? '')) {
      continue
    }

    const columns = tableCells(line)
    if (columns.length === 0) continue
    const rows: string[][] = []
    let cursor = index + 2
    while (cursor < lines.length && lines[cursor]?.includes('|')) {
      const cells = tableCells(lines[cursor])
      if (cells.length > 0) {
        rows.push(Array.from({ length: columns.length }, (_, cellIndex) => cells[cellIndex] ?? ''))
      }
      cursor += 1
    }
    if (rows.length > 0) {
      tables.push({
        title,
        artifact: {
          kind: 'table',
          title: title || 'Table',
          columns,
          rows,
        },
      })
    }
    title = null
    index = cursor - 1
  }

  return tables
}

function findClosingFence(lines: string[], start: number, marker: string): number {
  for (let index = start + 1; index < lines.length; index += 1) {
    const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[index] ?? '')
    if (close && close[1][0] === marker[0] && close[1].length >= marker.length) return index
  }
  return -1
}

function parseMeta(lines: string[]): { intent?: string; outcome?: string } {
  let intent: string | undefined
  let outcome: string | undefined
  for (const raw of lines) {
    const match = HOUSEKEEPING.exec(raw.trim())
    if (!match) continue
    const value = cleanInline(match[2].replace(/^["'“”]+|["'“”]+$/g, ''))
    if (!value) continue
    if (match[1].toLowerCase() === 'intent') intent ??= clip(value, 320)
    else outcome ??= clip(value, 360)
  }
  return { intent, outcome }
}

function titleFromInfo(info: string): string | null {
  const match = /title\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))/i.exec(info)
  return match ? cleanInline(match[1] ?? match[2] ?? match[3] ?? '') || null : null
}

/**
 * Parse the two map annotations the assistant can emit. The metadata block is
 * plain Markdown so it survives session logging, but the app removes it before
 * displaying the answer. Explicitly marked magic tables become result nodes.
 */
export function parseMapResult(raw: string): ParsedMapResult {
  const lines = raw.split(/\r?\n/)
  const output: string[] = []
  let intent: string | undefined
  let outcome: string | undefined
  const artifacts: TableArtifact[] = []
  let index = 0

  while (index < lines.length) {
    const open = FENCE_OPEN.exec(lines[index] ?? '')
    if (!open) {
      output.push(lines[index] ?? '')
      index += 1
      continue
    }
    const marker = open[1]
    const info = (open[2] ?? '').trim()
    const closeIndex = findClosingFence(lines, index, marker)
    if (closeIndex < 0) {
      output.push(...lines.slice(index))
      break
    }
    const body = lines.slice(index + 1, closeIndex)

    if (/^magic-meta(?:\s|$)/i.test(info)) {
      const meta = parseMeta(body)
      intent ??= meta.intent
      outcome ??= meta.outcome
      index = closeIndex + 1
      continue
    }

    if (/^magic-table(?:\s|$)/i.test(info)) {
      const requestedTitle = titleFromInfo(info)
      const tables = extractTables(body.join('\n'))
      if (tables.length === 0) {
        output.push(...lines.slice(index, closeIndex + 1))
        index = closeIndex + 1
        continue
      }
      for (const [tableIndex, table] of tables.entries()) {
        const title =
          requestedTitle || table.artifact.title || `Table ${artifacts.length + 1}`
        const artifact: TableArtifact = { ...table.artifact, title }
        artifacts.push(artifact)
        output.push(`[Result node: ${title}${tableIndex > 0 ? ` ${tableIndex + 1}` : ''}]`)
      }
      index = closeIndex + 1
      continue
    }

    // Ordinary code fences stay byte-for-byte intact, including tables shown
    // as syntax examples inside them.
    output.push(...lines.slice(index, closeIndex + 1))
    index = closeIndex + 1
  }

  const normalized = output
    .join('\n')
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n')
    .trim()
  return {
    text: normalized,
    ...(intent ? { intent } : {}),
    ...(outcome ? { outcome } : {}),
    artifacts,
  }
}

/**
 * Table rows can arrive as a plain Markdown table when the model ignores the
 * magic-table marker. This fallback is opt-in from callers so a protocol-aware
 * answer is never split twice.
 */
export function parseLooseTables(raw: string): TableArtifact[] {
  const lines = raw.split(/\r?\n/)
  const plain: string[] = []
  let index = 0
  while (index < lines.length) {
    const open = FENCE_OPEN.exec(lines[index] ?? '')
    if (!open) {
      plain.push(lines[index] ?? '')
      index += 1
      continue
    }
    const closeIndex = findClosingFence(lines, index, open[1])
    index = closeIndex < 0 ? lines.length : closeIndex + 1
  }
  return extractTables(plain.join('\n')).map((table, tableIndex) => ({
    ...table.artifact,
    title: table.artifact.title === 'Table' ? `Table ${tableIndex + 1}` : table.artifact.title,
  }))
}
