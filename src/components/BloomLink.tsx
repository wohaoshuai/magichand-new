import { memo } from 'react'
import { useSpringValue } from '../hooks/useSpringValue'
import {
  SPRING_BLOOM,
  SPRING_BLOOM_FAST,
  bloomLinkPath,
  cardEntrance,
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

/**
 * Bloom links grow from their parent while the entrance spring runs and snap
 * to new endpoints when their layout changes. During filter transitions the
 * parent hides the whole link SVG before repositioning these paths, so links
 * never need per-frame SVG repaints while the cards glide to their new slots.
 */
function BloomLinkComponent({
  source,
  target,
  rank,
  tone,
  quickEnter = false,
  skipEntrance = false,
}: BloomLinkProps) {
  // Share the card's entrance timing exactly: new and directly located nodes
  // paint together with their links on the first frame, and the initial bloom
  // springs and staggers in step with the cards.
  const entrance = cardEntrance(rank, { quickEnter, skipEntrance })
  const p = useSpringValue(
    1,
    entrance.quick ? SPRING_BLOOM_FAST : SPRING_BLOOM,
    entrance,
  )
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
    previous.tone === next.tone &&
    previous.quickEnter === next.quickEnter &&
    previous.skipEntrance === next.skipEntrance,
)
