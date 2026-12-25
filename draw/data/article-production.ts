import type { DrawDocument, DrawGraphDef } from '../types'

/**
 * Every JSON file under ./graphs/ becomes one graph keyed by its filename.
 * `import.meta.glob` keeps this registry conflict-free: adding a new workflow
 * graph only means dropping a new JSON file into that directory.
 */
const modules = import.meta.glob<DrawGraphDef>('./graphs/*.json', {
  eager: true,
  import: 'default',
})

const graphs: Record<string, DrawGraphDef> = {}
for (const [path, definition] of Object.entries(modules)) {
  const id = path.split('/').pop()?.replace(/\.json$/, '')
  if (id) graphs[id] = definition
}

const meta = {
  "version": "1.1",
  "title": "Article Production Graph",
  "subtitle": "文章生产流程 · 点击工作流卡片逐层下钻",
  "description": "A nested board graph of HeyEmmett's article-production process. Each workflow card opens its own card graph; any card with a `graph` reference can drill another level. It is standalone and not connected to Todo, DSH sessions or tasks; only the Magic Hand frontend/layout language is reused.",
  "sourceDoc": "docs/agent-prompts/article-production.zh.md",
  "startGraph": "overview",
  "phases": [
    {
      "id": "brief",
      "label": "01 · BRIEF",
      "title": "Brief & context"
    },
    {
      "id": "research",
      "label": "02 · RESEARCH",
      "title": "Research & evidence"
    },
    {
      "id": "write",
      "label": "03 · WRITE",
      "title": "Draft & assets"
    },
    {
      "id": "ship",
      "label": "04 · SHIP",
      "title": "Metadata, save & QA"
    },
    {
      "id": "after",
      "label": "05 · AFTER",
      "title": "Publish & measure"
    },
    {
      "id": "guardrail",
      "label": "GUARDRAILS",
      "title": "Data permissions & guardrails"
    }
  ]
} as Omit<DrawDocument, 'graphs'>

export const articleProductionDocument: DrawDocument = {
  ...meta,
  graphs,
}
