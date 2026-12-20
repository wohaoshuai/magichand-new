import { useEffect, useRef, useState } from 'react'
import {
  prefersReducedMotion,
  springAt,
  springSettled,
  type SpringConfig,
} from '../lib/motion'

interface SpringOptions {
  /** Value used before the first animation starts (defaults to the target). */
  from?: number
  /** Seconds before this segment begins. */
  delay?: number
  /** Skip the animation this segment. */
  immediate?: boolean
}

/**
 * A small spring driver built on the closed-form oscillator.
 *
 * The first segment starts at `from`; later target changes retarget from the
 * live position and velocity, so hover interactions interrupt each other
 * smoothly without a physics simulation or an animation library.
 */
export function useSpringValue(
  to: number,
  config: SpringConfig,
  { from = to, delay = 0, immediate = false }: SpringOptions = {},
): number {
  const [value, setValue] = useState(from)
  const live = useRef({ value: from, velocity: 0 })
  const initialised = useRef(false)

  useEffect(() => {
    if (prefersReducedMotion() || immediate) {
      live.current = { value: to, velocity: 0 }
      setValue(to)
      initialised.current = true
      return
    }

    const startFrom = initialised.current ? live.current.value : from
    const startVelocity = initialised.current ? live.current.velocity : 0
    initialised.current = true

    if (Math.abs(startFrom - to) < 0.0001 && Math.abs(startVelocity) < 0.001) {
      live.current = { value: to, velocity: 0 }
      setValue(to)
      return
    }

    const start = performance.now() + delay * 1000
    let frame = 0
    const tick = (now: number) => {
      if (now < start) {
        frame = requestAnimationFrame(tick)
        return
      }
      const seconds = (now - start) / 1000
      const sample = springAt(config, startFrom, to, startVelocity, seconds)
      live.current = sample
      setValue(sample.value)
      if (springSettled(config, startFrom, to, startVelocity, seconds)) {
        live.current = { value: to, velocity: 0 }
        setValue(to)
        return
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [to, config.stiffness, config.damping, config.mass, from, delay, immediate])

  return value
}
