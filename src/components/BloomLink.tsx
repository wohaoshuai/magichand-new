import { useSpringValue } from '../hooks/useSpringValue'
import { SPRING_BLOOM, bloomDelay, bloomLinkPath, type Vec2 } from '../lib/motion'

export type LinkTone = 'cool' | 'warm' | 'hot'

interface BloomLinkProps {
  source: Vec2
  target: Vec2
  rank: number
  tone: LinkTone
}

export function BloomLink({ source, target, rank, tone }: BloomLinkProps) {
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
