import {
  CARD_HEIGHT_MAX,
  CARD_HEIGHT_MIN,
  CARD_HEIGHT_SLIDER_STEP,
  CARD_HEIGHT_STEP,
  CARD_WIDTH_MAX,
  CARD_WIDTH_MIN,
  CARD_WIDTH_SLIDER_STEP,
  CARD_WIDTH_STEP,
  type CardSizeRange,
} from '../lib/card-size'

interface CardSizeControlProps {
  range: CardSizeRange
  onMinWidthChange: (value: number) => void
  onMaxWidthChange: (value: number) => void
  onMinHeightChange: (value: number) => void
  onMaxHeightChange: (value: number) => void
}

interface SizeRowProps {
  id: string
  label: string
  value: number
  min: number
  max: number
  sliderStep: number
  onStep: (direction: -1 | 1) => void
  onChange: (value: number) => void
  ariaLabel: string
}

function SizeRow({
  id,
  label,
  value,
  min,
  max,
  sliderStep,
  onStep,
  onChange,
  ariaLabel,
}: SizeRowProps) {
  return (
    <div
      className="density-control card-size-control__row"
      role="group"
      aria-label={`${ariaLabel} ${value}px`}
      title={`${ariaLabel} ${value}px`}
    >
      <span className="card-size-control__label" id={id} aria-hidden="true">
        {label}
      </span>
      <button
        type="button"
        className="density-control__button"
        onClick={() => onStep(-1)}
        disabled={value <= min}
        aria-label={`Decrease ${ariaLabel.toLowerCase()}`}
      >
        −
      </button>
      <span className="density-control__value" aria-hidden="true">
        {value}px
      </span>
      <button
        type="button"
        className="density-control__button"
        onClick={() => onStep(1)}
        disabled={value >= max}
        aria-label={`Increase ${ariaLabel.toLowerCase()}`}
      >
        +
      </button>
      <input
        type="range"
        className="density-control__slider"
        min={min}
        max={max}
        step={sliderStep}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={`${ariaLabel} slider`}
        aria-valuetext={`${value}px`}
        title={`Drag to change the ${ariaLabel.toLowerCase()}`}
      />
    </div>
  )
}

export function CardSizeControl({
  range,
  onMinWidthChange,
  onMaxWidthChange,
  onMinHeightChange,
  onMaxHeightChange,
}: CardSizeControlProps) {
  return (
    <div className="card-size-control">
      <span className="card-size-control__group" aria-hidden="true">
        Width
      </span>
      <SizeRow
        id="card-size-min-width-label"
        label="Min"
        value={range.minWidth}
        min={CARD_WIDTH_MIN}
        max={CARD_WIDTH_MAX}
        sliderStep={CARD_WIDTH_SLIDER_STEP}
        onStep={(direction) =>
          onMinWidthChange(range.minWidth + direction * CARD_WIDTH_STEP)
        }
        onChange={onMinWidthChange}
        ariaLabel="Minimum card width"
      />
      <SizeRow
        id="card-size-max-width-label"
        label="Max"
        value={range.maxWidth}
        min={CARD_WIDTH_MIN}
        max={CARD_WIDTH_MAX}
        sliderStep={CARD_WIDTH_SLIDER_STEP}
        onStep={(direction) =>
          onMaxWidthChange(range.maxWidth + direction * CARD_WIDTH_STEP)
        }
        onChange={onMaxWidthChange}
        ariaLabel="Maximum card width"
      />
      <span className="card-size-control__group" aria-hidden="true">
        Height
      </span>
      <SizeRow
        id="card-size-min-height-label"
        label="Min"
        value={range.minHeight}
        min={CARD_HEIGHT_MIN}
        max={CARD_HEIGHT_MAX}
        sliderStep={CARD_HEIGHT_SLIDER_STEP}
        onStep={(direction) =>
          onMinHeightChange(range.minHeight + direction * CARD_HEIGHT_STEP)
        }
        onChange={onMinHeightChange}
        ariaLabel="Minimum card height"
      />
      <SizeRow
        id="card-size-max-height-label"
        label="Max"
        value={range.maxHeight}
        min={CARD_HEIGHT_MIN}
        max={CARD_HEIGHT_MAX}
        sliderStep={CARD_HEIGHT_SLIDER_STEP}
        onStep={(direction) =>
          onMaxHeightChange(range.maxHeight + direction * CARD_HEIGHT_STEP)
        }
        onChange={onMaxHeightChange}
        ariaLabel="Maximum card height"
      />
    </div>
  )
}
