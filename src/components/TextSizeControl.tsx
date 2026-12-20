import { TEXT_SCALE_MAX, TEXT_SCALE_MIN } from '../hooks/useTextScale'

interface TextSizeControlProps {
  scale: number
  canDecrease: boolean
  canIncrease: boolean
  onStep: (direction: -1 | 1) => void
  onChange?: (scale: number) => void
  showValue?: boolean
  showSlider?: boolean
  className?: string
}

export function TextSizeControl({
  scale,
  canDecrease,
  canIncrease,
  onStep,
  onChange,
  showValue = false,
  showSlider = false,
  className,
}: TextSizeControlProps) {
  const percent = Math.round(scale * 100)
  return (
    <div
      className={`text-size${className ? ` ${className}` : ''}`}
      role="group"
      aria-label={`Text size ${percent}%`}
      title={`Text size ${percent}%`}
    >
      <span className="text-size__label" aria-hidden="true">Aa</span>
      <button
        type="button"
        className="text-size__button"
        onClick={() => onStep(-1)}
        disabled={!canDecrease}
        aria-label="Decrease text size"
      >
        −
      </button>
      {showValue && (
        <span className="text-size__value" aria-hidden="true">{percent}%</span>
      )}
      <button
        type="button"
        className="text-size__button"
        onClick={() => onStep(1)}
        disabled={!canIncrease}
        aria-label="Increase text size"
      >
        +
      </button>
      {showSlider && onChange && (
        <input
          type="range"
          className="text-size__slider"
          min={Math.round(TEXT_SCALE_MIN * 100)}
          max={Math.round(TEXT_SCALE_MAX * 100)}
          step={5}
          value={percent}
          onChange={(event) => onChange(Number(event.target.value) / 100)}
          aria-label={`Text and UI scale ${percent}%`}
          title="Drag to scale text and interface"
        />
      )}
    </div>
  )
}
