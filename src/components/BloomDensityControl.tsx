import {
  BLOOM_DENSITY_MAX,
  BLOOM_DENSITY_MIN,
  BLOOM_DENSITY_STEP,
} from '../lib/bloom-density'

interface BloomDensityControlProps {
  density: number
  canDecrease: boolean
  canIncrease: boolean
  onStep: (direction: -1 | 1) => void
  onChange: (density: number) => void
}

export function BloomDensityControl({
  density,
  canDecrease,
  canIncrease,
  onStep,
  onChange,
}: BloomDensityControlProps) {
  const percent = Math.round(density * 100)
  const minPercent = Math.round(BLOOM_DENSITY_MIN * 100)
  const maxPercent = Math.round(BLOOM_DENSITY_MAX * 100)
  const stepPercent = Math.round(BLOOM_DENSITY_STEP * 100)
  return (
    <div
      className="density-control"
      role="group"
      aria-label={`Flow density ${percent}%`}
      title={`Flow density ${percent}%`}
    >
      <button
        type="button"
        className="density-control__button"
        onClick={() => onStep(-1)}
        disabled={!canDecrease}
        aria-label="Decrease card density"
      >
        −
      </button>
      <span className="density-control__value" aria-hidden="true">
        {percent}%
      </span>
      <button
        type="button"
        className="density-control__button"
        onClick={() => onStep(1)}
        disabled={!canIncrease}
        aria-label="Increase card density"
      >
        +
      </button>
      <input
        type="range"
        className="density-control__slider"
        min={minPercent}
        max={maxPercent}
        step={stepPercent}
        value={percent}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
        aria-label={`Card density ${percent}%`}
        title="Drag to change how tightly Flow cards pack"
      />
    </div>
  )
}
