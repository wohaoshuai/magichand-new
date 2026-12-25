import type { DrawNode, Rect } from './types'
import { clamp } from './utils'

export const FOCUS_SCALE = 1.3
export const FOCUS_CLOSE_MS = 460

/**
 * Magic Hand's focus morph target, ported from src/lib/motion.ts and sized by
 * the same 130% default scale the main page uses.
 */
export function focusTargetRect(viewportWidth: number, viewportHeight: number, scale = FOCUS_SCALE): Rect {
  if (viewportWidth <= 900) {
    return {
      left: 12,
      top: 118,
      width: Math.max(240, viewportWidth - 24),
      height: Math.max(320, viewportHeight - 150),
    }
  }
  const ratio = 1.55
  const safeScale = clamp(scale, 0.7, 2)
  const minTop = Math.max(92, 44 + 40 * Math.min(safeScale, 1.5))
  const railHeight = 66 * Math.min(safeScale, 1.35)
  const railGap = 16 * Math.min(safeScale, 1.25)
  const bottomReserve = railGap + railHeight + 12
  const maxHeight = Math.max(320, viewportHeight - minTop - bottomReserve)
  const width = Math.min(1120 * safeScale, viewportWidth - 72, maxHeight * ratio)
  const height = width / ratio
  const availableBottom = viewportHeight - bottomReserve
  const top = Math.max(minTop, (minTop + availableBottom - height) / 2)
  return {
    left: (viewportWidth - width) / 2,
    top,
    width,
    height,
  }
}

export function detailCopyText(node: DrawNode): string {
  const parts: string[] = [node.title]
  if (node.summary && node.summary !== node.title) parts.push(node.summary)
  if (node.points?.length) {
    parts.push(node.points.map((item) => `- ${item}`).join('\n'))
  }
  const sections: Array<[string, string[] | undefined]> = [
    ['输入', node.inputs],
    ['输出', node.outputs],
    ['允许读取', node.reads],
    ['允许写入', node.writes],
    ['接口 / 数据源', node.apis],
    ['禁止', node.forbidden],
    ['规则', node.rules],
    ['质量门禁', node.gates],
    ['失败与降级', node.failures],
  ]
  for (const [label, items] of sections) {
    if (!items?.length) continue
    parts.push(`${label}\n${items.map((item) => `- ${item}`).join('\n')}`)
  }
  return parts.join('\n\n')
}
