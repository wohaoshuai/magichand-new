/**
 * Node geometry is the part the live site computes at runtime.
 *
 * Flow cards occupy the next slot of the organic bloom cloud in creation order,
 * so existing cards never move when a new one arrives while the cloud keeps its
 * irregular shape. The motion is layered on top: every node starts at its
 * family pill and springs into its slot.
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

/** Fraction of the usable canvas height where a tree's origin pill sits. */
export const TREE_CAMERA_ORIGIN_Y = 0.491
/** Breathing room kept between the top bar and the topmost card. */
export const TREE_TOP_MARGIN = 16

/**
 * Vertical camera translation for the Flow view.
 *
 * The top bar is fixed over the canvas, so the tree is centred in the space
 * below it instead of the full viewport. Without subtracting the top inset,
 * the upper cards of a bloom start underneath the top bar on shorter iPad
 * viewports.
 */
export function treeCameraY(
  viewportHeight: number,
  topInset: number,
  sessionY = 0,
): number {
  const safeTop = Math.min(Math.max(0, topInset), Math.max(0, viewportHeight))
  const usableHeight = Math.max(0, viewportHeight - safeTop)
  return safeTop + usableHeight * TREE_CAMERA_ORIGIN_Y - sessionY
}

/**
 * The first five slots form a balanced bloom around a family at y=0.
 * Each slot keeps the reference's roughly 1.67:1 plate ratio.
 */
export const BLOOM_SLOTS: BloomSlot[] = [
  { x: 560, y: 36, w: 152, h: 134 },
  { x: 792, y: -214, w: 118, h: 116 },
  { x: 1014, y: 42, w: 176, h: 152 },
  { x: 676, y: 268, w: 142, h: 128 },
  { x: 1185, y: -246, w: 134, h: 122 },
  { x: 1240, y: -80, w: 142, h: 128 },
  { x: 1302, y: 88, w: 152, h: 134 },
  { x: 528, y: -270, w: 118, h: 116 },
  { x: 820, y: 90, w: 112, h: 112 },
  { x: 1192, y: 222, w: 128, h: 120 },
  { x: 700, y: -64, w: 104, h: 108 },
  { x: 1464, y: -150, w: 150, h: 132 },
  { x: 1500, y: 252, w: 120, h: 120 },
  { x: 934, y: -386, w: 128, h: 120 },
  { x: 1214, y: 412, w: 120, h: 118 },
  { x: 770, y: 472, w: 112, h: 116 },
  { x: 1410, y: -360, w: 112, h: 112 },
  { x: 1580, y: -10, w: 134, h: 124 },
  { x: 610, y: -470, w: 108, h: 110 },
  { x: 1090, y: -110, w: 100, h: 104 },
]

const OUTER_SLOT_COUNT = 100
// Extra headroom so slots that only touch the fixed cloud at 100% still do not
// overlap after text scaling spreads cards by up to 2x.
const OUTER_SLOT_CLEARANCE = 1.2

function slotsOverlap(a: BloomSlot, b: BloomSlot, clearance = 1): boolean {
  return (
    Math.abs(a.x - b.x) < ((a.w + b.w) / 2) * clearance &&
    Math.abs(a.y - b.y) < ((a.h + b.h) / 2) * clearance
  )
}

/**
 * Build a deterministic set of extra slots by greedily claiming the free grid
 * cell nearest the main bloom. Keeping this order stable means a busy tree
 * never rearranges cards that are already on screen.
 */
function buildOuterSlots(count: number): BloomSlot[] {
  const placed = BLOOM_SLOTS.map((slot) => ({ ...slot }))
  const candidates: { x: number; y: number }[] = []
  for (let x = 500; x <= 5000; x += 260) {
    for (let y = -1800; y <= 1800; y += 230) candidates.push({ x, y })
  }
  candidates.sort((a, b) => {
    const da = Math.hypot((a.x - 1100) / 1.35, a.y)
    const db = Math.hypot((b.x - 1100) / 1.35, b.y)
    return da - db || a.y - b.y || a.x - b.x
  })

  const outer: BloomSlot[] = []
  for (let index = BLOOM_SLOTS.length; index < BLOOM_SLOTS.length + count; index += 1) {
    const base = BLOOM_SLOTS[index % BLOOM_SLOTS.length]
    const spot = candidates.find(({ x, y }) => {
      const candidate = { x, y, w: base.w, h: base.h }
      return !placed.some((existing) =>
        slotsOverlap(candidate, existing, OUTER_SLOT_CLEARANCE),
      )
    })
    if (!spot) break
    const slot = { x: spot.x, y: spot.y, w: base.w, h: base.h }
    placed.push(slot)
    outer.push(slot)
  }
  return outer
}

const OUTER_SLOTS = buildOuterSlots(OUTER_SLOT_COUNT)

export function slotFor(index: number): BloomSlot {
  if (index < BLOOM_SLOTS.length) return BLOOM_SLOTS[index]
  const outer = OUTER_SLOTS[index - BLOOM_SLOTS.length]
  if (outer) return outer
  // Pathological forests beyond the grid capacity: keep the slot deterministic
  // and push it further right instead of stacking it on top of another card.
  const base = BLOOM_SLOTS[index % BLOOM_SLOTS.length]
  const lap = Math.floor(index / BLOOM_SLOTS.length)
  return { ...base, x: base.x + lap * 280, y: base.y }
}

/**
 * Flow layout keeps the original bloom-cloud arrangement.
 *
 * Every node claims the next slot of the organic cloud in creation order:
 * the first twenty use the hand-placed BLOOM_SLOTS, and later nodes extend
 * into deterministic outer slots. Positions never shift when another node
 * arrives, and the irregular cloud keeps flow from collapsing into a grid.
 * The motion is layered on top: every node starts at its family pill and
 * springs into its slot.
 */
export interface BloomNodeRef {
  id: string
  parentId: string | null
}

export interface BloomPlacement extends BloomSlot {
  id: string
  parentId: string | null
}

export interface BloomLayoutBounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

export interface BloomLayout {
  placements: BloomPlacement[]
  byId: Map<string, BloomPlacement>
  bounds: BloomLayoutBounds
}

export function layoutBloomNodes(nodes: BloomNodeRef[]): BloomLayout {
  const placements: BloomPlacement[] = nodes.map((node, index) => ({
    id: node.id,
    parentId: node.parentId,
    ...slotFor(index),
  }))
  const byId = new Map(placements.map((placement) => [placement.id, placement]))

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const placement of placements) {
    minX = Math.min(minX, placement.x - placement.w / 2)
    maxX = Math.max(maxX, placement.x + placement.w / 2)
    minY = Math.min(minY, placement.y - placement.h / 2)
    maxY = Math.max(maxY, placement.y + placement.h / 2)
  }
  if (!placements.length) {
    minX = 0
    maxX = 0
    minY = 0
    maxY = 0
  }

  return { placements, byId, bounds: { minX, maxX, minY, maxY } }
}

/**
 * Positions are assigned by creation order and never shifted when a new tree
 * is added: 0, −58, +58, −116, +116, … This keeps an existing forest stable.
 */
export function sessionPillY(index: number, scale = 1): number {
  if (index === 0) return 0
  const ring = Math.ceil(index / 2)
  return (index % 2 === 1 ? -1 : 1) * ring * SESSION_Y_GAP * scale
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
