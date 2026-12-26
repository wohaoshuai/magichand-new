/**
 * The motion vocabulary recovered from dmcg.co/archive.
 *
 * Everything hero-like settles with one cubic-bezier and one spring family.
 * Keeping these as plain functions means the UI and the tests share the same
 * clock, and a future canvas/WebGL renderer can reuse them unchanged.
 */

import { isPerformanceMode } from './performance-mode'

export type Vec2 = { x: number; y: number }
export type Rect = { left: number; top: number; width: number; height: number }

export const ARCHIVE_EASE = [0.22, 1, 0.36, 1] as const
export const ARCHIVE_EASE_CSS = 'cubic-bezier(.22, 1, .36, 1)'
export const BLOOM_EXIT_MS = 420
export const FOCUS_OPEN_MS = 720
export const FOCUS_CLOSE_MS = 460

export interface SpringConfig {
  stiffness: number
  damping: number
  mass: number
}

export const SPRING_BLOOM: SpringConfig = { stiffness: 64, damping: 15, mass: 1 }
/**
 * Snappier entrance for nodes added to a tree that is already on screen.
 * The initial tree keeps the slow bloom cadence; a newly added node should
 * become readable almost immediately instead of waiting behind the stagger.
 */
export const SPRING_BLOOM_FAST: SpringConfig = { stiffness: 260, damping: 26, mass: 1 }
export const SPRING_GROW: SpringConfig = { stiffness: 170, damping: 21, mass: 1 }
export const SPRING_GROW_DOWN: SpringConfig = { stiffness: 300, damping: 26, mass: 1 }
export const SPRING_PUSH: SpringConfig = { stiffness: 230, damping: 22, mass: 1 }
export const SPRING_RETURN: SpringConfig = { stiffness: 110, damping: 17, mass: 1 }

/** A new card starts already partly bloomed (visible near its parent) and springs home. */
export const QUICK_BLOOM_START = 0.28

export const bloomDelay = (rank: number, quick = false): number =>
  quick
    ? 0.04 + 0.012 * Math.min(Math.max(rank, 0), 4)
    : 0.26 + 0.024 * Math.min(Math.max(rank, 0), 40)

export interface CardEntrance {
  from: number
  delay: number
  immediate: boolean
  /** True for the short, local entrance used when a card is added live. */
  quick: boolean
}

/**
 * Initial cards use the slow staggered bloom. Newly added cards get a fast,
 * local rise-in that is readable from its first frame (never an empty canvas),
 * while direct-located layers still paint fully settled immediately. Tree size
 * does not change the initial load cadence.
 */
export function cardEntrance(
  rank: number,
  { quickEnter = false, skipEntrance = false } = {},
): CardEntrance {
  if (skipEntrance) {
    return { from: 1, delay: 0, immediate: true, quick: false }
  }
  if (quickEnter) {
    return { from: QUICK_BLOOM_START, delay: 0, immediate: false, quick: true }
  }
  // Every initial tree load uses the same staggered bloom, whether the tree has
  // five cards or several hundred.
  return {
    from: 0,
    delay: bloomDelay(rank),
    immediate: false,
    quick: false,
  }
}

/**
 * Loading bloom cadence is identical for big and small trees; only direct
 * locate navigation (and explicit skipEntrance callers) paints cards settled.
 */
export function skipsBloomEntrance(skipEntrance: boolean | undefined, _nodeCount: number): boolean {
  return skipEntrance === true
}

/**
 * Rank-based stagger is capped at 40 steps in `bloomDelay`, so on large trees
 * every node past rank 40 would otherwise wait the full 1.22s before starting
 * and the canvas would stay mostly blank. Compress large-tree ranks into a
 * short range so all cards begin within roughly the same window as a small
 * tree while keeping their distance-order stagger.
 */
export const LARGE_TREE_BLOOM_STEPS = 12

export function compressBloomRanks(
  ranks: Record<string, number>,
  nodeCount: number,
): Record<string, number> {
  if (nodeCount <= 40) return ranks
  const maxRank = Math.max(1, nodeCount - 1)
  const compressed: Record<string, number> = {}
  for (const [id, rank] of Object.entries(ranks)) {
    const normalized = Math.max(0, rank) / maxRank
    compressed[id] = Math.min(
      LARGE_TREE_BLOOM_STEPS,
      Math.max(0, Math.round(normalized * LARGE_TREE_BLOOM_STEPS)),
    )
  }
  return compressed
}

export const growForWidth = (width: number): number => Math.max(1.12, 196 / width)
/** Shared cap so small and large trees use the same hover zoom scale. */
export const HOVER_GROW_MAX = 1.06
export const hoverGrowForWidth = (width: number): number =>
  Math.min(growForWidth(width), HOVER_GROW_MAX)

export const cardMass = (width: number, height: number): number =>
  0.6 + Math.min(0.7, (width * height) / 24000)

/** CSS-like cubic-bezier evaluator: solve x(t) for progress, return y(t). */
export function cubicBezier(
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
    for (let i = 0; i < 8; i += 1) {
      const x = sampleX(t) - progress
      if (Math.abs(x) < 1e-6) return sampleY(t)
      const dx = slope(t)
      if (Math.abs(dx) < 1e-6) break
      t -= x / dx
    }
    let low = 0
    let high = 1
    t = progress
    for (let i = 0; i < 24; i += 1) {
      const x = sampleX(t)
      if (Math.abs(x - progress) < 1e-6) break
      if (x < progress) low = t
      else high = t
      t = (low + high) / 2
    }
    return sampleY(t)
  }
}

export const archiveEase = cubicBezier(...ARCHIVE_EASE)

/**
 * Closed-form damped harmonic oscillator.
 *
 * from + v0 describes the state at t=0; the result is the position at time t
 * (seconds). Handles underdamped, critically damped and overdamped springs so
 * designer-supplied stiffness/damping/mass values never have to be special-cased.
 */
export function springAt(
  config: SpringConfig,
  from: number,
  to: number,
  velocity: number,
  t: number,
): { value: number; velocity: number } {
  if (t <= 0) return { value: from, velocity }
  const { stiffness, damping, mass } = config
  const omega0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  const x0 = from - to
  const decay = Math.exp(-zeta * omega0 * t)

  if (Math.abs(zeta - 1) < 1e-5) {
    const b = velocity + omega0 * x0
    const x = (x0 + b * t) * Math.exp(-omega0 * t)
    const v = (b - omega0 * (x0 + b * t)) * Math.exp(-omega0 * t)
    return { value: to + x, velocity: v }
  }

  if (zeta < 1) {
    const omegaD = omega0 * Math.sqrt(1 - zeta ** 2)
    const a = x0
    const b = (velocity + zeta * omega0 * x0) / omegaD
    const cos = Math.cos(omegaD * t)
    const sin = Math.sin(omegaD * t)
    const x = decay * (a * cos + b * sin)
    const v = decay * (-zeta * omega0 * (a * cos + b * sin) + omegaD * (-a * sin + b * cos))
    return { value: to + x, velocity: v }
  }

  const root = Math.sqrt(zeta ** 2 - 1)
  const r1 = -omega0 * (zeta - root)
  const r2 = -omega0 * (zeta + root)
  const a = (velocity - r2 * x0) / (r1 - r2)
  const b = x0 - a
  const x = a * Math.exp(r1 * t) + b * Math.exp(r2 * t)
  const v = a * r1 * Math.exp(r1 * t) + b * r2 * Math.exp(r2 * t)
  return { value: to + x, velocity: v }
}

export function springSettled(
  config: SpringConfig,
  from: number,
  to: number,
  velocity: number,
  t: number,
): boolean {
  if (t < 0.1) return false
  const { value, velocity: v } = springAt(config, from, to, velocity, t)
  return Math.abs(value - to) < 0.002 && Math.abs(v) < 0.01
}

/**
 * The reference's focus overlay morph. Card rect in, centred figure out.
 * Starts with the exact clicked screen rect and ends on a 940 × 559 figure
 * constrained by the viewport, leaving room for the title bar and thumb rail.
 */
export function focusTargetRect(
  viewportWidth: number,
  viewportHeight: number,
  scale = 1,
): Rect {
  if (viewportWidth <= 900) {
    return {
      left: 12,
      top: 118,
      width: Math.max(240, viewportWidth - 24),
      height: Math.max(320, viewportHeight - 150),
    }
  }
  // Leave enough room for the action bar above and the status rail below,
  // including when the UI/text scale grows, while giving long results a
  // comfortable reading pane instead of cutting content/rail off at the bottom.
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

export function prefersReducedMotion(): boolean {
  if (isPerformanceMode()) return true
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function lerp(a: number, b: number, p: number): number {
  return a + (b - a) * p
}

/** One curve used to re-bend every bloom link toward its source node. */
export function bloomLinkPath(source: Vec2, target: Vec2, progress = 1): string {
  const x = lerp(source.x, target.x, progress)
  const y = lerp(source.y, target.y, progress)
  const dx = x - source.x
  const c1 = source.x + dx * 0.52
  const c2 = x - dx * 0.52
  return `M ${source.x.toFixed(2)} ${source.y.toFixed(2)} C ${c1.toFixed(2)} ${source.y.toFixed(2)} ${c2.toFixed(2)} ${y.toFixed(2)} ${x.toFixed(2)} ${y.toFixed(2)}`
}

export function rootLinkPath(from: Vec2, to: Vec2): string {
  const midX = (from.x + to.x) / 2
  return `M ${from.x.toFixed(2)} ${from.y.toFixed(2)} C ${midX.toFixed(2)} ${from.y.toFixed(2)} ${midX.toFixed(2)} ${to.y.toFixed(2)} ${to.x.toFixed(2)} ${to.y.toFixed(2)}`
}
