/**
 * Pure helpers for the expanded tree canvas.
 *
 * Every layer after the root is laid out as a subtree under the card that
 * opened it (indented under that card, below the parent layer) and connected
 * with orthogonal tree links. `expandedTo` decides how many layers are shown,
 * so expansion presets behave like a map scale: collapse to L1 or expand to Ln.
 */

export const TREE_GAP = 48

export interface TreeAnchorInput {
  /** Card left/top in the parent layer's local world coordinates. */
  x: number
  y: number
  width: number
  height: number
  col: number
  row?: number
}

export interface TreeTopNodeInput {
  x: number
  y: number
  width: number
  height: number
}

export interface TreeLayerInput {
  depth: number
  graphId: string
  title: string
  worldW: number
  worldH: number
  /** Card in the previous layer that this layer is expanded from. */
  anchor?: TreeAnchorInput
  /** Top-most card of every column in this layer (tree link endpoints). */
  topNodes: TreeTopNodeInput[]
  gapX: number
}

export interface TreeLayerLayout extends TreeLayerInput {
  offsetX: number
  offsetY: number
  /** Expansion node id for multi-branch trees (single-path layouts omit it). */
  id?: string
  parentId?: string | null
  anchorNodeId?: string
}

export interface TreeLink {
  fromDepth: number
  toDepth: number
  paths: string[]
  dots: Array<{ x: number; y: number }>
}

export interface LayerTreeLayout {
  width: number
  height: number
  bands: TreeLayerLayout[]
  links: TreeLink[]
}

export interface SceneView {
  x: number
  y: number
  scale: number
}

export interface SceneFitInsets {
  top?: number
  bottom?: number
  side?: number
  minScale?: number
  maxScale?: number
}

/** Camera focus glide duration (kept snappy so keyboard focus never lags behind). */
export const FOCUS_TRANSITION_MS = 240

/**
 * Camera focus transition curve: Magic Hand's archive ease — a quick departure
 * with a long, soft settle, so the eye arrives before the motion stops.
 */
export const FOCUS_TRANSITION_CURVE = [0.22, 1, 0.36, 1] as const

/** CSS-like cubic-bezier evaluator: solve x(t) for progress, return y(t). */
export function cubicBezierCurve(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): (progress: number) => number {
  const sampleX = (t: number) =>
    3 * (1 - t) ** 2 * t * x1 + 3 * (1 - t) * t ** 2 * x2 + t ** 3
  const sampleY = (t: number) =>
    3 * (1 - t) ** 2 * t * y1 + 3 * (1 - t) * t ** 2 * y2 + t ** 3
  const slope = (t: number) =>
    3 * (1 - t) ** 2 * x1 +
    6 * (1 - t) * t * (x2 - x1) +
    3 * t ** 2 * (1 - x2)

  return (progress: number) => {
    if (progress <= 0) return 0
    if (progress >= 1) return 1
    let t = progress
    for (let index = 0; index < 8; index += 1) {
      const x = sampleX(t) - progress
      if (Math.abs(x) < 1e-6) return sampleY(t)
      const dx = slope(t)
      if (Math.abs(dx) < 1e-6) break
      t -= x / dx
    }
    let low = 0
    let high = 1
    t = progress
    for (let index = 0; index < 24; index += 1) {
      const x = sampleX(t)
      if (Math.abs(x - progress) < 1e-6) break
      if (x < progress) low = t
      else high = t
      t = (low + high) / 2
    }
    return sampleY(t)
  }
}

export const focusTransitionCurve = cubicBezierCurve(...FOCUS_TRANSITION_CURVE)

/** Ease a camera move between two views on the focus transition curve. */
export function interpolateSceneView(
  from: SceneView,
  to: SceneView,
  progress: number,
): SceneView {
  const eased = focusTransitionCurve(Math.min(1, Math.max(0, progress)))
  return {
    x: from.x + (to.x - from.x) * eased,
    y: from.y + (to.y - from.y) * eased,
    scale: from.scale + (to.scale - from.scale) * eased,
  }
}

export function layoutLayerTree(inputs: TreeLayerInput[]): LayerTreeLayout {
  const bands: TreeLayerLayout[] = []
  let width = 0
  let height = 0

  inputs.forEach((input, index) => {
    let offsetX = 0
    let offsetY = 0
    if (index > 0) {
      const parent = bands[index - 1]
      const anchor = input.anchor
      if (anchor) {
        const anchorCenterX = parent.offsetX + anchor.x + anchor.width / 2
        offsetX = Math.max(0, Math.round(anchorCenterX - input.worldW / 2))
      }
      offsetY = parent.offsetY + parent.worldH + TREE_GAP
    }
    const band: TreeLayerLayout = { ...input, offsetX, offsetY }
    bands.push(band)
    width = Math.max(width, offsetX + input.worldW)
    height = Math.max(height, offsetY + input.worldH)
  })

  const links: TreeLink[] = []
  for (let index = 1; index < bands.length; index += 1) {
    const parent = bands[index - 1]
    const child = bands[index]
    const anchor = child.anchor
    const topNodes = child.topNodes
    if (!anchor || topNodes.length === 0) continue

    const parentBottom = parent.offsetY + parent.worldH
    const childTopY = child.offsetY + Math.min(...topNodes.map((node) => node.y))
    const busY = Math.round((parentBottom + childTopY) / 2)
    const fromX = parent.offsetX + anchor.x + anchor.width / 2
    const fromY = parent.offsetY + anchor.y + anchor.height

    // Leave the anchor card downwards, jog sideways into the nearest column
    // gutter so the stem never crosses a card in a lower row, then run to the
    // horizontal bus above the child layer.
    const gutterX =
      anchor.col > 0
        ? parent.offsetX + anchor.x - child.gapX / 2
        : parent.offsetX + anchor.x + anchor.width + child.gapX / 2
    const jogY = fromY + 14
    const paths: string[] = [
      `M ${fromX} ${fromY} L ${fromX} ${jogY} L ${gutterX} ${jogY} L ${gutterX} ${busY}`,
    ]

    const targets = topNodes.map((node) => ({
      x: child.offsetX + node.x + node.width / 2,
      y: child.offsetY + node.y,
    }))
    const xs = [gutterX, ...targets.map((target) => target.x)]
    const busMin = Math.min(...xs)
    const busMax = Math.max(...xs)
    if (busMax - busMin > 0.5) {
      paths.push(`M ${busMin} ${busY} L ${busMax} ${busY}`)
    }
    for (const target of targets) {
      paths.push(`M ${target.x} ${busY} L ${target.x} ${target.y}`)
    }

    links.push({
      fromDepth: parent.depth,
      toDepth: child.depth,
      paths,
      dots: targets.map((target) => ({ x: target.x, y: target.y })),
    })
  }

  return { width, height, bands, links }
}

/**
 * Fit the whole expanded tree between the floating top bar and the bottom
 * edge, capping the scale at the same value the single-layer fit uses.
 */
export function fitLayerScene(
  layout: LayerTreeLayout,
  rect: { width: number; height: number },
  insets: SceneFitInsets = {},
): SceneView {
  const top = insets.top ?? 104
  const bottom = insets.bottom ?? 48
  const side = insets.side ?? 36
  const minScale = insets.minScale ?? 0.2
  const maxScale = insets.maxScale ?? 1.3
  const availableW = Math.max(1, rect.width - side * 2)
  const availableH = Math.max(1, rect.height - top - bottom)
  const raw = Math.min(availableW / Math.max(1, layout.width), availableH / Math.max(1, layout.height))
  const scale = Math.min(maxScale, Math.max(minScale, raw))
  const x = (rect.width - layout.width * scale) / 2
  const y = top + Math.max(0, (availableH - layout.height * scale) / 2)
  return { x, y, scale }
}

/**
 * Keep the card scale untouched and only shift the camera so the frontier
 * layer (depth) stays in view. When the whole tree already fits at this scale
 * the layout is centered like `fitLayerScene`; otherwise the focused layer is
 * bottom-aligned above the bottom inset (so its parents stay visible above
 * it), or top-aligned when the layer itself is taller than the viewport.
 */
export function focusLayerScene(
  layout: LayerTreeLayout,
  depth: number,
  scale: number,
  rect: { width: number; height: number },
  insets: SceneFitInsets = {},
): SceneView {
  const top = insets.top ?? 104
  const bottom = insets.bottom ?? 48
  const side = insets.side ?? 36
  const availableW = Math.max(1, rect.width - side * 2)
  const availableH = Math.max(1, rect.height - top - bottom)
  const target =
    layout.bands.find((band) => band.depth === depth) ?? layout.bands[layout.bands.length - 1]

  let x: number
  if (layout.width * scale <= availableW + 0.5) {
    x = side + (availableW - layout.width * scale) / 2
  } else if (target) {
    const targetW = target.worldW * scale
    x =
      targetW <= availableW
        ? side + (availableW - targetW) / 2 - target.offsetX * scale
        : rect.width / 2 - (target.offsetX + target.worldW / 2) * scale
  } else {
    x = (rect.width - layout.width * scale) / 2
  }

  let y: number
  if (layout.height * scale <= availableH + 0.5) {
    y = top + (availableH - layout.height * scale) / 2
  } else if (target) {
    const targetH = target.worldH * scale
    y =
      targetH <= availableH - 28
        ? top + availableH - targetH - target.offsetY * scale
        : top + 28 - target.offsetY * scale
  } else {
    y = top
  }

  return { x, y, scale }
}

/**
 * Focus a span of consecutive layers (for example the focused layer and the
 * child layer it just auto-expanded) at the current scale. Keeps the focused
 * card and its new children on screen together when possible.
 */
export function focusLayerSpan(
  layout: LayerTreeLayout,
  fromDepth: number,
  toDepth: number,
  scale: number,
  rect: { width: number; height: number },
  insets: SceneFitInsets = {},
): SceneView {
  const top = insets.top ?? 104
  const bottom = insets.bottom ?? 48
  const side = insets.side ?? 36
  const availableW = Math.max(1, rect.width - side * 2)
  const availableH = Math.max(1, rect.height - top - bottom)
  const fromBand =
    layout.bands.find((band) => band.depth === fromDepth) ?? layout.bands[0]
  const toBand =
    layout.bands.find((band) => band.depth === toDepth) ??
    layout.bands[layout.bands.length - 1]
  if (!fromBand || !toBand) return { x: 0, y: 0, scale }

  const spanLeft = Math.min(fromBand.offsetX, toBand.offsetX)
  const spanRight = Math.max(
    fromBand.offsetX + fromBand.worldW,
    toBand.offsetX + toBand.worldW,
  )
  const spanTop = fromBand.offsetY
  const spanBottom = toBand.offsetY + toBand.worldH
  const spanW = Math.max(1, spanRight - spanLeft)
  const spanH = Math.max(1, spanBottom - spanTop)

  let x: number
  if (layout.width * scale <= availableW + 0.5) {
    x = side + (availableW - layout.width * scale) / 2
  } else if (spanW * scale <= availableW + 0.5) {
    x = side + (availableW - spanW * scale) / 2 - spanLeft * scale
  } else {
    x = rect.width / 2 - ((spanLeft + spanRight) / 2) * scale
  }

  let y: number
  if (layout.height * scale <= availableH + 0.5) {
    y = top + (availableH - layout.height * scale) / 2
  } else if (spanH * scale <= availableH + 0.5) {
    y = top + (availableH - spanH * scale) / 2 - spanTop * scale
  } else {
    y = top + 28 - spanTop * scale
  }

  return { x, y, scale }
}

/**
 * Multi-branch variant of `focusLayerScene`: target a specific expansion panel
 * by id instead of a depth, keeping the same shared-camera rules.
 */
export function focusPanelScene(
  layout: LayerTreeLayout,
  panelId: string,
  scale: number,
  rect: { width: number; height: number },
  insets: SceneFitInsets = {},
): SceneView {
  const top = insets.top ?? 104
  const bottom = insets.bottom ?? 48
  const side = insets.side ?? 36
  const availableW = Math.max(1, rect.width - side * 2)
  const availableH = Math.max(1, rect.height - top - bottom)
  const target =
    layout.bands.find((band) => band.id === panelId) ??
    layout.bands[layout.bands.length - 1]

  let x: number
  if (layout.width * scale <= availableW + 0.5) {
    x = side + (availableW - layout.width * scale) / 2
  } else if (target) {
    const targetW = target.worldW * scale
    x =
      targetW <= availableW
        ? side + (availableW - targetW) / 2 - target.offsetX * scale
        : rect.width / 2 - (target.offsetX + target.worldW / 2) * scale
  } else {
    x = (rect.width - layout.width * scale) / 2
  }

  let y: number
  if (layout.height * scale <= availableH + 0.5) {
    y = top + (availableH - layout.height * scale) / 2
  } else if (target) {
    const targetH = target.worldH * scale
    y =
      targetH <= availableH - 28
        ? top + availableH - targetH - target.offsetY * scale
        : top + 28 - target.offsetY * scale
  } else {
    y = top
  }

  return { x, y, scale }
}

/**
 * Multi-branch variant of `focusLayerSpan`: keep a parent expansion and the
 * child expansion it just opened visible together at the current scale.
 */
export function focusPanelSpan(
  layout: LayerTreeLayout,
  fromId: string,
  toId: string,
  scale: number,
  rect: { width: number; height: number },
  insets: SceneFitInsets = {},
): SceneView {
  const top = insets.top ?? 104
  const bottom = insets.bottom ?? 48
  const side = insets.side ?? 36
  const availableW = Math.max(1, rect.width - side * 2)
  const availableH = Math.max(1, rect.height - top - bottom)
  const fromBand = layout.bands.find((band) => band.id === fromId) ?? layout.bands[0]
  const toBand =
    layout.bands.find((band) => band.id === toId) ??
    layout.bands[layout.bands.length - 1]
  if (!fromBand || !toBand) return { x: 0, y: 0, scale }

  const spanLeft = Math.min(fromBand.offsetX, toBand.offsetX)
  const spanRight = Math.max(
    fromBand.offsetX + fromBand.worldW,
    toBand.offsetX + toBand.worldW,
  )
  const spanTop = Math.min(fromBand.offsetY, toBand.offsetY)
  const spanBottom = Math.max(
    fromBand.offsetY + fromBand.worldH,
    toBand.offsetY + toBand.worldH,
  )
  const spanW = Math.max(1, spanRight - spanLeft)
  const spanH = Math.max(1, spanBottom - spanTop)

  let x: number
  if (layout.width * scale <= availableW + 0.5) {
    x = side + (availableW - layout.width * scale) / 2
  } else if (spanW * scale <= availableW + 0.5) {
    x = side + (availableW - spanW * scale) / 2 - spanLeft * scale
  } else {
    x = rect.width / 2 - ((spanLeft + spanRight) / 2) * scale
  }

  let y: number
  if (layout.height * scale <= availableH + 0.5) {
    y = top + (availableH - layout.height * scale) / 2
  } else if (spanH * scale <= availableH + 0.5) {
    y = top + (availableH - spanH * scale) / 2 - spanTop * scale
  } else {
    y = top + 28 - spanTop * scale
  }

  return { x, y, scale }
}
