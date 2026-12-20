/**
 * Node geometry is the part the live site computes at runtime.
 *
 * We keep a small, fixed slot cloud so existing nodes never jump when a new
 * task grows from a session. The motion is layered on top: every node starts at
 * its family pill and springs into its slot.
 */
export interface BloomSlot {
  x: number
  y: number
  w: number
  h: number
}

export const SESSION_X_GAP = 72
export const SESSION_Y_GAP = 58
export const ROOT_ORIGIN = { x: 0, y: 0 }

/**
 * The first five slots form a balanced bloom around a family at y=0.
 * Each slot keeps the reference's roughly 1.67:1 plate ratio.
 */
export const BLOOM_SLOTS: BloomSlot[] = [
  { x: 560, y: 36, w: 152, h: 92 },
  { x: 792, y: -214, w: 118, h: 72 },
  { x: 1014, y: 42, w: 176, h: 104 },
  { x: 676, y: 268, w: 142, h: 86 },
  { x: 1185, y: -246, w: 134, h: 80 },
  { x: 1240, y: -80, w: 142, h: 86 },
  { x: 1302, y: 88, w: 152, h: 92 },
  { x: 528, y: -270, w: 118, h: 72 },
  { x: 820, y: 90, w: 112, h: 68 },
  { x: 1192, y: 196, w: 128, h: 78 },
  { x: 700, y: -64, w: 104, h: 64 },
  { x: 1464, y: -150, w: 150, h: 90 },
  { x: 1500, y: 252, w: 120, h: 74 },
  { x: 934, y: -386, w: 128, h: 78 },
  { x: 1214, y: 412, w: 120, h: 74 },
  { x: 770, y: 472, w: 112, h: 68 },
  { x: 1410, y: -360, w: 112, h: 68 },
  { x: 1580, y: -10, w: 134, h: 82 },
  { x: 610, y: -470, w: 108, h: 66 },
  { x: 1090, y: -110, w: 100, h: 62 },
]

export function slotFor(index: number): BloomSlot {
  const base = BLOOM_SLOTS[index % BLOOM_SLOTS.length]
  if (index < BLOOM_SLOTS.length) return base
  // Very large forests: add a deterministic outer ring rather than stacking.
  const lap = Math.floor(index / BLOOM_SLOTS.length)
  const angle = (index * 137.508 * Math.PI) / 180
  return {
    ...base,
    x: base.x + Math.cos(angle) * 320 * lap,
    y: base.y + Math.sin(angle) * 320 * lap,
  }
}

/**
 * Positions are assigned by creation order and never shifted when a new tree
 * is added: 0, −58, +58, −116, +116, … This keeps an existing forest stable.
 */
export function sessionPillY(index: number): number {
  if (index === 0) return 0
  const ring = Math.ceil(index / 2)
  return (index % 2 === 1 ? -1 : 1) * ring * SESSION_Y_GAP
}

/** Distance rank, matching the reference's `rank = distance order from pill`. */
export function rankNodesByDistance(
  nodes: { id: string }[],
  positions: Record<string, { x: number; y: number }>,
  origin: { x: number; y: number },
): Record<string, number> {
  const ordered = [...nodes].sort((a, b) => {
    const pa = positions[a.id]
    const pb = positions[b.id]
    const da = (pa.x - origin.x) ** 2 + (pa.y - origin.y) ** 2
    const db = (pb.x - origin.x) ** 2 + (pb.y - origin.y) ** 2
    return da - db
  })
  return Object.fromEntries(ordered.map((node, index) => [node.id, index]))
}

export function descendantsOf(
  nodes: { id: string; parentId: string | null }[],
  rootId: string,
): Set<string> {
  const found = new Set<string>([rootId])
  let grew = true
  while (grew) {
    grew = false
    for (const node of nodes) {
      if (node.parentId && found.has(node.parentId) && !found.has(node.id)) {
        found.add(node.id)
        grew = true
      }
    }
  }
  return found
}

export function ancestorsOf(
  nodes: { id: string; parentId: string | null }[],
  id: string,
): Set<string> {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const result = new Set<string>()
  let current = byId.get(id)
  while (current) {
    result.add(current.id)
    current = current.parentId ? byId.get(current.parentId) : undefined
  }
  return result
}
