export interface DrawPhase {
  id: string
  label: string
  title: string
}

export interface DrawNode {
  id: string
  order: number
  kicker: string
  phase: string
  title: string
  summary: string
  col: number
  row: number
  optional?: boolean
  kind?: 'step' | 'note' | 'contract' | 'item'
  label?: string
  categoryTitle?: string
  categoryShort?: string
  graph?: string
  /** Plain important bullet points for info cards (preferred over rigid contract fields). */
  points?: string[]
  inputs?: string[]
  outputs?: string[]
  reads?: string[]
  writes?: string[]
  apis?: string[]
  forbidden?: string[]
  rules?: string[]
  gates?: string[]
  failures?: string[]
}

export interface DrawEdge {
  from: string
  to: string
  label?: string
  kind?: 'main' | 'optional' | 'feedback'
}

export interface DrawGraphDef {
  title: string
  subtitle?: string
  description?: string
  nodes: DrawNode[]
  edges: DrawEdge[]
}

export interface DrawDocument {
  version: string
  title: string
  subtitle: string
  description?: string
  sourceDoc?: string
  startGraph: string
  phases: DrawPhase[]
  graphs: Record<string, DrawGraphDef>
}

export interface View {
  x: number
  y: number
  scale: number
}

/**
 * Card presentation mode for /draw.
 * - `standard`: full plate with background, head pill, title and footer summary.
 * - `ultra`: title-only labels with no card background, for very dense maps.
 */
export type CardDisplayMode = 'standard' | 'ultra'

export interface Vec2 {
  x: number
  y: number
}

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

export interface EdgeModel {
  from: string
  to: string
  kind: 'main' | 'optional' | 'feedback' | undefined
  index: number
  d: string
}

export interface GraphModel {
  id: string
  title: string
  subtitle: string
  nodes: DrawNode[]
  nodeById: Map<string, DrawNode>
  edges: EdgeModel[]
  sequence: DrawNode[]
  cols: number
  rows: number
  worldW: number
  worldH: number
}

export interface NavEntry {
  graphId: string
  /** Node in the parent graph that opened this graph. */
  anchorNodeId?: string
}

export interface ExpansionNode {
  id: string
  parentId: string | null
  graphId: string
  /** Card in the parent expansion that opened this graph. */
  anchorNodeId?: string
  depth: number
  title: string
}

export type ExpansionMap = Record<string, ExpansionNode>

export interface DragState {
  pointerId: number
  pointerType: string
  /** Movement distance before a press turns into a pan. */
  slop: number
  startX: number
  startY: number
  /** Pointer coordinates where the pan actually starts (after the slop). */
  anchorX: number
  anchorY: number
  originX: number
  originY: number
  scale: number
  active: boolean
  samples: Array<{ x: number; y: number; t: number }>
}
