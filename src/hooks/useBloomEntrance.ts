import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { PERFORMANCE_MODE_EVENT } from '../lib/performance-mode'
import {
  SPRING_BLOOM,
  SPRING_BLOOM_FAST,
  cardEntrance,
  prefersReducedMotion,
  springAt,
  type Vec2,
} from '../lib/motion'

interface BloomEntranceOptions {
  quickEnter?: boolean
  skipEntrance?: boolean
}

/** SPRING_BLOOM settles by ~0.94s; 1s leaves a tiny ease-out tail. */
const BLOOM_DURATION_MS = 1000
const BLOOM_STEPS = 24
/** Newly added cards replay the same source-to-slot bloom with a faster spring. */
const QUICK_BLOOM_DURATION_MS = 420
const QUICK_BLOOM_STEPS = 32
const QUICK_BLOOM_MIN_OPACITY = 0.5

/**
 * Runs the bloom entrance spring as a Web Animation on a wrapper's
 * transform/opacity instead of through React state or a per-card rAF loop.
 * With 100+ cards blooming at once the browser can play the sampled closed-form
 * spring without re-rendering React trees or recalculating layout each frame.
 */
export function useBloomEntrance(
  ref: RefObject<HTMLElement | null>,
  source: Vec2,
  target: Vec2,
  rank: number,
  { quickEnter = false, skipEntrance = false }: BloomEntranceOptions = {},
): void {
  const progressRef = useRef(0)
  const geometryRef = useRef({ source, target })
  geometryRef.current = { source, target }
  const animationRef = useRef<Animation | null>(null)
  const applyRef = useRef<(progress: number) => void>(() => {})
  applyRef.current = (progress: number) => {
    const element = ref.current
    if (!element) return
    progressRef.current = progress
    if (progress >= 1 - 1e-4) {
      element.style.transform = ''
      element.style.opacity = ''
      return
    }
    const { source: from, target: to } = geometryRef.current
    const x = (from.x - to.x) * (1 - progress)
    const y = (from.y - to.y) * (1 - progress)
    const scale = 0.38 + 0.62 * progress
    const opacity = Math.min(1, 1.6 * progress)
    const floor = quickEnter && !skipEntrance ? QUICK_BLOOM_MIN_OPACITY : 0
    element.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
    element.style.opacity = `${Math.max(floor, opacity)}`
  }

  const cancelAnimation = () => {
    const animation = animationRef.current
    animationRef.current = null
    if (animation) animation.cancel()
  }

  // Keep the anchor at its final position immediately when layout props change
  // (filter compaction, scale, etc.) instead of replaying the entrance.
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    if (animationRef.current) {
      cancelAnimation()
      progressRef.current = 1
    }
    applyRef.current(progressRef.current)
  }, [source.x, source.y, target.x, target.y])

  const initialisedRef = useRef(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const entrance = cardEntrance(rank, { quickEnter, skipEntrance })
    const startFrom = initialisedRef.current ? progressRef.current : entrance.from
    initialisedRef.current = true
    cancelAnimation()
    if (
      prefersReducedMotion() ||
      entrance.immediate ||
      Math.abs(startFrom - 1) < 0.0001 ||
      typeof element.animate !== 'function'
    ) {
      applyRef.current(1)
      return
    }
    applyRef.current(startFrom)

    const { source: from, target: to } = geometryRef.current
    const keyframes: Keyframe[] = []
    if (entrance.quick) {
      for (let step = 0; step <= QUICK_BLOOM_STEPS; step += 1) {
        const offset = step / QUICK_BLOOM_STEPS
        const progress =
          step === QUICK_BLOOM_STEPS
            ? 1
            : springAt(
                SPRING_BLOOM_FAST,
                entrance.from,
                1,
                0,
                (offset * QUICK_BLOOM_DURATION_MS) / 1000,
              ).value
        keyframes.push({
          offset,
          transform: `translate(${(from.x - to.x) * (1 - progress)}px, ${
            (from.y - to.y) * (1 - progress)
          }px) scale(${0.38 + 0.62 * progress})`,
          opacity: Math.max(
            QUICK_BLOOM_MIN_OPACITY,
            Math.min(1, 1.6 * progress),
          ),
        })
      }
    } else {
      for (let step = 0; step <= BLOOM_STEPS; step += 1) {
        const offset = step / BLOOM_STEPS
        const progress =
          step === BLOOM_STEPS
            ? 1
            : springAt(
                SPRING_BLOOM,
                startFrom,
                1,
                0,
                (offset * BLOOM_DURATION_MS) / 1000,
              ).value
        keyframes.push({
          offset,
          transform: `translate(${(from.x - to.x) * (1 - progress)}px, ${
            (from.y - to.y) * (1 - progress)
          }px) scale(${0.38 + 0.62 * progress})`,
          opacity: Math.min(1, 1.6 * progress),
        })
      }
    }
    const animation = element.animate(keyframes, {
      duration: entrance.quick ? QUICK_BLOOM_DURATION_MS : BLOOM_DURATION_MS,
      delay: Math.max(0, entrance.delay * 1000),
      easing: 'linear',
      fill: 'both',
    })
    animationRef.current = animation
    animation.onfinish = () => {
      if (animationRef.current !== animation) return
      animationRef.current = null
      progressRef.current = 1
      element.style.transform = ''
      element.style.opacity = ''
      animation.cancel()
    }
    return () => {
      if (animationRef.current === animation) {
        animationRef.current = null
        animation.cancel()
      }
    }
  }, [quickEnter, rank, skipEntrance])

  // Turning performance mode on cancels any in-flight bloom immediately.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onPerformance = (event: Event) => {
      const enabled = (event as CustomEvent<{ enabled?: boolean }>).detail?.enabled
      if (!enabled) return
      cancelAnimation()
      progressRef.current = 1
      applyRef.current(1)
    }
    window.addEventListener(PERFORMANCE_MODE_EVENT, onPerformance)
    return () => window.removeEventListener(PERFORMANCE_MODE_EVENT, onPerformance)
  }, [])

}
