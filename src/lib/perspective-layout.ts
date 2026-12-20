import type { PerspectiveGroup } from './perspective'

/** Unscaled card size in the perspective tree; matches the result-card budgets. */
export const PERSPECTIVE_CARD_WIDTH = 144
export const PERSPECTIVE_CARD_HEIGHT = 142

const EDGE_X = 28
const ROOT_PILL_WIDTH = 196
const ROOT_PILL_HEIGHT = 42
const GROUP_PILL_WIDTH = 190
const GROUP_PILL_HEIGHT = 48
const ROOT_GAP_X = 56
const GROUP_GAP_X = 56
const CARD_COL_GAP = 16
const CARD_ROW_GAP = 16
const GROUP_GAP_Y = 30
const BOTTOM_BUFFER = 170
const MAX_CARDS_PER_ROW = 4

export interface PerspectivePillLayout {
  /** Top-left corner in layer coordinates. */
  x: number
  y: number
  width: number
  height: number
}

export interface PerspectiveCardLayout {
  nodeId: string
  groupId: string
  groupIndex: number
  /** Center point, matching TaskCard's translate(-50%, -50%) anchoring. */
  x: number
  y: number
  width: number
  height: number
}

export interface PerspectiveGroupLayout extends PerspectiveGroup {
  index: number
  /** Bounding box around the group's branch pill and its card cluster. */
  x: number
  y: number
  width: number
  height: number
  pill: PerspectivePillLayout
  cardsPerRow: number
}

export interface PerspectiveLayout {
  groups: PerspectiveGroupLayout[]
  cards: PerspectiveCardLayout[]
  cardById: Record<string, PerspectiveCardLayout>
  /** Root pill (the tree title) that every group branches from. */
  root: PerspectivePillLayout | null
  width: number
  height: number
  scale: number
  cardWidth: number
  cardHeight: number
}

export interface PerspectiveLayoutOptions {
  viewportWidth: number
  scale: number
}

/** Top inset leaves space for the tree + perspective switchers at the left. */
export function perspectiveTopInset(scale: number): number {
  const s = Math.min(2, Math.max(0.5, scale))
  // Clears the tree switcher, perspective tabs, and hint at every text scale.
  return 60 + 24 * s + 112 * Math.min(s, 1.4) + Math.max(0, s - 1.4) * 18
}

/**
 * Perspective tree: the tree root pill branches to one pill per group
 * (workstream or status), and every card in that group branches from its pill.
 * The geometry mirrors the flow tree's pill -> bezier -> card grammar instead
 * of boxing cards into a grid board.
 */
export function layoutPerspective(
  groups: PerspectiveGroup[],
  options: PerspectiveLayoutOptions,
): PerspectiveLayout {
  const scale = Math.min(2.2, Math.max(0.5, options.scale || 1))
  const cardWidth = PERSPECTIVE_CARD_WIDTH * scale
  const cardHeight = PERSPECTIVE_CARD_HEIGHT * scale
  const colGap = CARD_COL_GAP * scale
  const rowGap = CARD_ROW_GAP * scale
  const rootWidth = ROOT_PILL_WIDTH * scale
  const rootHeight = ROOT_PILL_HEIGHT * scale
  const groupPillWidth = GROUP_PILL_WIDTH * scale
  const groupPillHeight = GROUP_PILL_HEIGHT * scale
  const top = perspectiveTopInset(scale)

  const rootX = EDGE_X
  const groupX = rootX + rootWidth + ROOT_GAP_X * scale
  const cardsLeft = groupX + groupPillWidth + GROUP_GAP_X * scale
  const availableWidth = Math.max(cardWidth, options.viewportWidth - cardsLeft - EDGE_X)
  const cardsPerRow = Math.max(
    1,
    Math.min(
      MAX_CARDS_PER_ROW,
      Math.floor((availableWidth + colGap) / (cardWidth + colGap)),
    ),
  )

  const nonEmpty = groups.filter((group) => group.nodeIds.length > 0)
  if (nonEmpty.length === 0) {
    return {
      groups: [],
      cards: [],
      cardById: {},
      root: null,
      width: options.viewportWidth,
      height: top,
      scale,
      cardWidth,
      cardHeight,
    }
  }

  const groupLayouts: PerspectiveGroupLayout[] = []
  const cards: PerspectiveCardLayout[] = []
  const cardById: Record<string, PerspectiveCardLayout> = {}
  let cursorY = top
  let maxRight = 0

  nonEmpty.forEach((group, index) => {
    const rows = Math.ceil(group.nodeIds.length / cardsPerRow)
    const columns = Math.min(cardsPerRow, group.nodeIds.length)
    const clusterWidth = columns * cardWidth + Math.max(0, columns - 1) * colGap
    const clusterHeight = rows * cardHeight + Math.max(0, rows - 1) * rowGap
    const groupHeight = Math.max(groupPillHeight, clusterHeight)
    const x = groupX
    const y = cursorY
    const width = cardsLeft + clusterWidth - x
    const layout: PerspectiveGroupLayout = {
      ...group,
      index,
      x,
      y,
      width,
      height: groupHeight,
      pill: {
        x: groupX,
        // Keep the branch label attached to the first card row so tall groups
        // still show their header at the top of the cluster.
        y: y + (cardHeight - groupPillHeight) / 2,
        width: groupPillWidth,
        height: groupPillHeight,
      },
      cardsPerRow,
    }
    groupLayouts.push(layout)

    const clusterTop = y + (groupHeight - clusterHeight) / 2
    group.nodeIds.forEach((nodeId, cardIndex) => {
      const row = Math.floor(cardIndex / cardsPerRow)
      const column = cardIndex % cardsPerRow
      const itemsInRow = Math.min(
        cardsPerRow,
        group.nodeIds.length - row * cardsPerRow,
      )
      const rowWidth = itemsInRow * cardWidth + Math.max(0, itemsInRow - 1) * colGap
      const rowLeft = cardsLeft + (clusterWidth - rowWidth) / 2
      const card: PerspectiveCardLayout = {
        nodeId,
        groupId: group.id,
        groupIndex: index,
        x: rowLeft + column * (cardWidth + colGap) + cardWidth / 2,
        y: clusterTop + row * (cardHeight + rowGap) + cardHeight / 2,
        width: cardWidth,
        height: cardHeight,
      }
      cards.push(card)
      cardById[nodeId] = card
    })

    maxRight = Math.max(maxRight, x + width)
    cursorY += groupHeight + GROUP_GAP_Y * scale
  })

  const contentHeight = cursorY - GROUP_GAP_Y * scale - top
  const bottomBuffer = BOTTOM_BUFFER * Math.min(scale, 1.5)

  return {
    groups: groupLayouts,
    cards,
    cardById,
    root: {
      x: rootX,
      y: top,
      width: rootWidth,
      height: rootHeight,
    },
    width: Math.max(options.viewportWidth, maxRight + EDGE_X),
    height: top + contentHeight + bottomBuffer,
    scale,
    cardWidth,
    cardHeight,
  }
}
