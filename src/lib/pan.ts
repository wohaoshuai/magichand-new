import { clamp, springAt, type SpringConfig, type Vec2 } from './motion'

/**
 * Pan gesture physics shared by the canvas camera.
 *
 * Touch panning should feel like a native map: track the finger 1:1 inside the
 * bounds, resist elastically past them, coast with friction after a flick and
 * settle back with a critically damped spring.
 */

export interface PointerSample {
  x: number
  y: number
  t: number
}

export const PAN_MAX_POSITIVE = 600
export const PAN_RUBBER_BAND = 0.34
export const PAN_FRICTION = 3.4
export const PAN_MAX_FLING_SPEED = 3600
export const PAN_MIN_FLING_SPEED = 40
export const PAN_STOP_SPEED = 6
export const PAN_VELOCITY_WINDOW_MS = 100
export const PAN_VELOCITY_PAUSE_MS = 80
export const PAN_SAMPLE_RETENTION_MS = 160
export const PAN_SLOP_TOUCH = 6
export const PAN_SLOP_MOUSE = 4

/**
 * Upper bound for dragging the canvas downward (positive pan Y).
 *
 * 600px is the normal overscroll allowance, but a tall or enlarged bloom can
 * have its topmost cards further above the viewport than that. The bound must
 * still let the user pull those cards below the fixed top bar, so it grows
 * with the content instead of clipping the top of the tree.
 */
export function topRevealPanLimit(input: {
  cameraY: number
  minY: number
  topInset: number
  margin?: number
  base?: number
}): number {
  const { cameraY, minY, topInset, margin = 16, base = PAN_MAX_POSITIVE } = input
  const needed = topInset + margin - (cameraY + minY)
  return Math.max(base, Math.ceil(needed))
}

/** Overdamped spring used to unwind rubber-band overscroll without bouncing. */
export const PAN_RETURN_SPRING: SpringConfig = { stiffness: 170, damping: 27, mass: 1 }

export function panSlop(pointerType: string): number {
  return pointerType === 'mouse' ? PAN_SLOP_MOUSE : PAN_SLOP_TOUCH
}

/** Compress raw drag distance beyond a bound, mirroring iOS rubber-banding. */
export function bandPanAxis(
  value: number,
  min: number,
  max: number,
  resistance = PAN_RUBBER_BAND,
): number {
  if (value < min) return min - (min - value) * resistance
  if (value > max) return max + (value - max) * resistance
  return value
}

/** How much of the finger movement is translated to the screen at this point. */
export function bandDerivative(
  value: number,
  min: number,
  max: number,
  resistance = PAN_RUBBER_BAND,
): number {
  return value < min || value > max ? resistance : 1
}

export interface PanVelocityOptions {
  windowMs?: number
  pauseMs?: number
  maxSpeed?: number
}

/**
 * Estimate release velocity (px/s) from recent pointer samples. A finger that
 * paused before lifting should not fling the canvas.
 */
export function panVelocity(
  samples: readonly PointerSample[],
  now: number,
  options: PanVelocityOptions = {},
): Vec2 {
  const {
    windowMs = PAN_VELOCITY_WINDOW_MS,
    pauseMs = PAN_VELOCITY_PAUSE_MS,
    maxSpeed = PAN_MAX_FLING_SPEED,
  } = options
  if (samples.length < 2) return { x: 0, y: 0 }
  const end = samples[samples.length - 1]
  if (now - end.t > pauseMs) return { x: 0, y: 0 }

  let start = end
  for (let index = samples.length - 2; index >= 0; index -= 1) {
    const candidate = samples[index]
    if (end.t - candidate.t > windowMs) break
    start = candidate
  }
  const dt = end.t - start.t
  if (dt < 6) return { x: 0, y: 0 }

  let vx = ((end.x - start.x) / dt) * 1000
  let vy = ((end.y - start.y) / dt) * 1000
  const speed = Math.hypot(vx, vy)
  if (speed > maxSpeed) {
    const scale = maxSpeed / speed
    vx *= scale
    vy *= scale
  }
  return { x: vx, y: vy }
}

/** Exact exponential friction step so momentum is frame-rate independent. */
export function decayAxis(
  position: number,
  velocity: number,
  dt: number,
  friction = PAN_FRICTION,
): { position: number; velocity: number } {
  if (dt <= 0) return { position, velocity }
  const decay = Math.exp(-friction * dt)
  return {
    position: position + (velocity * (1 - decay)) / friction,
    velocity: velocity * decay,
  }
}

export type PanAxisMode = 'idle' | 'inertia' | 'spring'

export interface PanAxisMotion {
  mode: PanAxisMode
  position: number
  velocity: number
  target: number
  origin: number
  startedAt: number
  springVelocity: number
}

export function idlePanAxis(position: number): PanAxisMotion {
  return {
    mode: 'idle',
    position,
    velocity: 0,
    target: position,
    origin: position,
    startedAt: 0,
    springVelocity: 0,
  }
}

export interface ReleasePanAxisInput {
  position: number
  velocity: number
  min: number
  max: number
  now: number
  /** False for mouse drags and reduced-motion users. */
  inertia: boolean
}

/** Decide what an axis should do the moment the pointer lifts. */
export function releasePanAxis(input: ReleasePanAxisInput): PanAxisMotion {
  const { position, velocity, min, max, now, inertia } = input
  if (position < min || position > max) {
    const target = clamp(position, min, max)
    return {
      mode: 'spring',
      position,
      velocity: 0,
      target,
      origin: position,
      startedAt: now,
      springVelocity: velocity,
    }
  }
  if (inertia && Math.abs(velocity) >= PAN_MIN_FLING_SPEED) {
    return {
      mode: 'inertia',
      position,
      velocity,
      target: position,
      origin: position,
      startedAt: now,
      springVelocity: 0,
    }
  }
  return idlePanAxis(position)
}

/** Advance one axis by a frame, moving from inertia into an edge spring. */
export function advancePanAxis(
  axis: PanAxisMotion,
  min: number,
  max: number,
  dt: number,
  now: number,
): PanAxisMotion {
  if (axis.mode === 'idle') return axis
  if (axis.mode === 'inertia') {
    const next = decayAxis(axis.position, axis.velocity, dt)
    if (next.position < min || next.position > max) {
      const bound = next.position < min ? min : max
      const position = bound + (next.position - bound) * PAN_RUBBER_BAND
      const velocity = next.velocity * PAN_RUBBER_BAND
      return {
        mode: 'spring',
        position,
        velocity,
        target: bound,
        origin: position,
        startedAt: now,
        springVelocity: velocity,
      }
    }
    if (Math.abs(next.velocity) < PAN_STOP_SPEED) return idlePanAxis(next.position)
    return { ...axis, position: next.position, velocity: next.velocity }
  }

  const elapsed = Math.max(0, (now - axis.startedAt) / 1000)
  const sample = springAt(
    PAN_RETURN_SPRING,
    axis.origin,
    axis.target,
    axis.springVelocity,
    elapsed,
  )
  if (
    elapsed > 0.06 &&
    Math.abs(sample.value - axis.target) < 0.1 &&
    Math.abs(sample.velocity) < 2
  ) {
    return idlePanAxis(axis.target)
  }
  return { ...axis, position: sample.value, velocity: sample.velocity }
}
