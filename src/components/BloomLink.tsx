import { memo } from 'react'
import { useSpringValue } from '../hooks/useSpringValue'
import {
  SPRING_BLOOM,
  bloomDelay,
  bloomLinkPath,
  type Vec2,
} from '../lib/motion'

export type LinkTone = 'cool' | 'warm' | 'hot'

interface BloomLinkProps {
  source: Vec2
  target: Vec2
  rank: number
  tone: LinkTone
}

/**
 * Bloom links grow from their parent while the entrance spring runs and snap
 * to new endpoints when their layout changes. During filter transitions the
 * parent hides the whole link SVG before repositioning these paths, so links
 * never need per-frame SVG repaints while the cards glide to their new slots.
 */
function BloomLinkComponent({ source, target, rank, tone }: BloomLinkProps) {
  const p = useSpringValue(1, SPRING_BLOOM, { from: 0, delay: bloomDelay(rank) })
  return (
    <path
      className={`node-link node-link--bloom node-link--${tone}`}
      d={bloomLinkPath(source, target, p)}
      vectorEffect="non-scaling-stroke"
      opacity={Math.min(1, 1.6 * p)}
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
    previous.tone === next.tone,
)
