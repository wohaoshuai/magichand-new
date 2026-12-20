interface TextSizeControlProps {
  scale: number
  canDecrease: boolean
  canIncrease: boolean
  onStep: (direction: -1 | 1) => void
  showValue?: boolean
  className?: string
}

export function TextSizeControl({
  scale,
  canDecrease,
  canIncrease,
  onStep,
  showValue = false,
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
    </div>
  )
}
