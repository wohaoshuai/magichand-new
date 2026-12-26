import { memo, useEffect, useLayoutEffect, useRef } from 'react'
import { PERFORMANCE_MODE_EVENT } from '../lib/performance-mode'
import {
  SPRING_BLOOM,
  SPRING_BLOOM_FAST,
  bloomLinkPath,
  cardEntrance,
  prefersReducedMotion,
  springAt,
  type Vec2,
} from '../lib/motion'

export type LinkTone = 'cool' | 'warm' | 'hot'

interface BloomLinkProps {
  source: Vec2
  target: Vec2
  rank: number
  tone: LinkTone
  /** True for links to nodes added after the initial tree. */
  quickEnter?: boolean
  /** Draw at full length immediately when a direct locate opens the tree. */
  skipEntrance?: boolean
}

const BLOOM_DURATION_MS = 1000
const QUICK_BLOOM_DURATION_MS = 420
/** Enough samples for a smooth spring on the SVG stroke without heavy keyframe objects. */
const LINK_BLOOM_STEPS = 12

/**
 * Bloom links grow from their parent while the entrance spring runs and snap
 * to new endpoints when their layout changes. The entrance is drawn with a
 * WAAPI stroke-dashoffset animation (the path is normalized with pathLength=1)
 * so hundreds of links in a large tree do not schedule a React render per
 * frame the way a per-link state spring would.
 */
function BloomLinkComponent({
  source,
  target,
  rank,
  tone,
  quickEnter = false,
  skipEntrance = false,
}: BloomLinkProps) {
  const pathRef = useRef<SVGPathElement>(null)
  const animationRef = useRef<Animation | null>(null)
  const geometryKeyRef = useRef<string | null>(null)

  const cancelAnimation = () => {
    const animation = animationRef.current
    animationRef.current = null
    if (animation) animation.cancel()
  }

  const finish = () => {
    cancelAnimation()
    const element = pathRef.current
    if (!element) return
    element.style.strokeDasharray = ''
    element.style.strokeDashoffset = ''
    element.style.opacity = ''
  }

  useLayoutEffect(() => {
    const key = `${source.x},${source.y},${target.x},${target.y},${rank},${quickEnter ? 1 : 0},${skipEntrance ? 1 : 0}`
    const geometryChanged = geometryKeyRef.current !== null && geometryKeyRef.current !== key
    geometryKeyRef.current = key
    const element = pathRef.current
    if (!element) return
    cancelAnimation()
    // Repositioning after the initial bloom snaps to the new endpoints; the
    // parent hides the SVG while filter reflow happens.
    if (geometryChanged && !quickEnter) {
      finish()
      return
    }
    const entrance = cardEntrance(rank, { quickEnter, skipEntrance })
    if (prefersReducedMotion() || entrance.immediate || typeof element.animate !== 'function') {
      finish()
      return
    }
    const config = entrance.quick ? SPRING_BLOOM_FAST : SPRING_BLOOM
    const duration = entrance.quick ? QUICK_BLOOM_DURATION_MS : BLOOM_DURATION_MS
    const keyframes: Keyframe[] = []
    for (let step = 0; step <= LINK_BLOOM_STEPS; step += 1) {
      const offset = step / LINK_BLOOM_STEPS
      const progress =
        step === LINK_BLOOM_STEPS
          ? 1
          : springAt(config, entrance.from, 1, 0, (offset * duration) / 1000).value
      keyframes.push({
        offset,
        strokeDashoffset: `${1 - progress}`,
        opacity: Math.min(1, 1.6 * progress),
      })
    }
    element.style.strokeDasharray = '1 1'
    element.style.strokeDashoffset = `${1 - entrance.from}`
    element.style.opacity = `${Math.min(1, 1.6 * entrance.from)}`
    const animation = element.animate(keyframes, {
      duration,
      delay: Math.max(0, entrance.delay * 1000),
      easing: 'linear',
      fill: 'both',
    })
    animationRef.current = animation
    animation.onfinish = () => {
      if (animationRef.current !== animation) return
      // finish() cancels and clears the finished WAAPI animation; without the
      // cancel, hundreds of finished paths would keep animation fill styles.
      finish()
    }
    return () => {
      if (animationRef.current === animation) {
        animationRef.current = null
        animation.cancel()
      }
    }
  }, [source.x, source.y, target.x, target.y, rank, quickEnter, skipEntrance])

  // Leaving performance mode / direct locate should not strand a half-drawn link.
  useEffect(() => {
    if (typeof window === 'undefined') return
    const onPerformance = (event: Event) => {
      const enabled = (event as CustomEvent<{ enabled?: boolean }>).detail?.enabled
      if (!enabled) return
      finish()
    }
    window.addEventListener(PERFORMANCE_MODE_EVENT, onPerformance)
    return () => {
      window.removeEventListener(PERFORMANCE_MODE_EVENT, onPerformance)
      cancelAnimation()
    }
  }, [])

  return (
    <path
      ref={pathRef}
      className={`node-link node-link--bloom node-link--${tone}`}
      d={bloomLinkPath(source, target, 1)}
      pathLength={1}
      vectorEffect="non-scaling-stroke"
    />
  )
}

/** Endpoint objects are recreated by the parent on each render; compare values. */
export const BloomLink = memo(
  BloomLinkComponent,
  (previous, next) =>
    previous.source.x === next.source.x &&
    previous.source.y === next.source.y &&
    previous.target.x === next.target.x &&
    previous.target.y === next.target.y &&
    previous.rank === next.rank &&
    previous.tone === next.tone &&
    previous.quickEnter === next.quickEnter &&
    previous.skipEntrance === next.skipEntrance,
)
