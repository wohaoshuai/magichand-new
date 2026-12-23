import type { TaskNode } from '../../shared/types'
import '../model-badge.css'

export function ModelBadge({ node, detail = false }: { node: TaskNode; detail?: boolean }) {
  if (!node.execBadge || !node.execModel) return null
  return (
    <span className="model-badge" aria-label={`${node.execBadge.label} model`} title={`${node.execBadge.label} · ${node.execModel}`}>
      <span className="model-badge__badge">{node.execBadge.glyph}</span>
      {detail && <span className="model-badge__id">{node.execModel}</span>}
    </span>
  )
}
