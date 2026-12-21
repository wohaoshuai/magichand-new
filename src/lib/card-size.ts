/**
 * Runtime bounds for the organic Flow card width and height ranges.
 *
 * The bloom layout hands each card one of twenty hand-tuned shapes whose
 * widths originally ranged from 173px to 211px and heights from 120px to
 * 152px. These four numbers let the Runtime panel remap both ranges: every
 * shape keeps its relative place between the smallest and largest card in each
 * dimension, so width and height randomness can be tuned independently.
 */
export interface CardSizeRange {
  minWidth: number
  maxWidth: number
  minHeight: number
  maxHeight: number
}

export const CARD_WIDTH_MIN = 100
export const CARD_WIDTH_MAX = 360
/** Step used by the −/+ buttons; the range slider moves one pixel at a time. */
export const CARD_WIDTH_STEP = 5
export const CARD_WIDTH_SLIDER_STEP = 1
export const CARD_HEIGHT_MIN = 80
export const CARD_HEIGHT_MAX = 360
export const CARD_HEIGHT_STEP = 5
export const CARD_HEIGHT_SLIDER_STEP = 1
export const CARD_SIZE_STORAGE_KEY = 'magichand.card-size-range'

export const DEFAULT_CARD_SIZE_RANGE: CardSizeRange = {
  minWidth: 173,
  maxWidth: 211,
  minHeight: 120,
  maxHeight: 152,
}

function clampCardDimension(
  value: number,
  fallback: number,
  min: number,
  max: number,
): number {
  if (!Number.isFinite(value)) return fallback
  const rounded = Math.round(value)
  return Math.min(max, Math.max(min, rounded))
}

export function clampCardWidth(value: number, fallback: number): number {
  return clampCardDimension(value, fallback, CARD_WIDTH_MIN, CARD_WIDTH_MAX)
}

export function clampCardHeight(value: number, fallback: number): number {
  return clampCardDimension(value, fallback, CARD_HEIGHT_MIN, CARD_HEIGHT_MAX)
}

export function normalizeCardSizeRange(
  value: Partial<CardSizeRange> | null | undefined,
): CardSizeRange {
  const minWidth = clampCardWidth(
    Number(value?.minWidth),
    DEFAULT_CARD_SIZE_RANGE.minWidth,
  )
  const maxWidth = clampCardWidth(
    Number(value?.maxWidth),
    DEFAULT_CARD_SIZE_RANGE.maxWidth,
  )
  const minHeight = clampCardHeight(
    Number(value?.minHeight),
    DEFAULT_CARD_SIZE_RANGE.minHeight,
  )
  const maxHeight = clampCardHeight(
    Number(value?.maxHeight),
    DEFAULT_CARD_SIZE_RANGE.maxHeight,
  )
  return {
    minWidth: Math.min(minWidth, maxWidth),
    maxWidth: Math.max(minWidth, maxWidth),
    minHeight: Math.min(minHeight, maxHeight),
    maxHeight: Math.max(minHeight, maxHeight),
  }
}

/** Raising the minimum past the maximum carries the maximum with it. */
export function withCardMinWidth(
  current: CardSizeRange,
  value: number,
): CardSizeRange {
  const minWidth = clampCardWidth(value, current.minWidth)
  return normalizeCardSizeRange({
    ...current,
    minWidth,
    maxWidth: Math.max(current.maxWidth, minWidth),
  })
}

/** Lowering the maximum past the minimum carries the minimum with it. */
export function withCardMaxWidth(
  current: CardSizeRange,
  value: number,
): CardSizeRange {
  const maxWidth = clampCardWidth(value, current.maxWidth)
  return normalizeCardSizeRange({
    ...current,
    minWidth: Math.min(current.minWidth, maxWidth),
    maxWidth,
  })
}

export function withCardMinHeight(
  current: CardSizeRange,
  value: number,
): CardSizeRange {
  const minHeight = clampCardHeight(value, current.minHeight)
  return normalizeCardSizeRange({
    ...current,
    minHeight,
    maxHeight: Math.max(current.maxHeight, minHeight),
  })
}

/** Lowering the maximum past the minimum carries the minimum with it. */
export function withCardMaxHeight(
  current: CardSizeRange,
  value: number,
): CardSizeRange {
  const maxHeight = clampCardHeight(value, current.maxHeight)
  return normalizeCardSizeRange({
    ...current,
    minHeight: Math.min(current.minHeight, maxHeight),
    maxHeight,
  })
}

export function isDefaultCardSizeRange(range: CardSizeRange): boolean {
  return (
    range.minWidth === DEFAULT_CARD_SIZE_RANGE.minWidth &&
    range.maxWidth === DEFAULT_CARD_SIZE_RANGE.maxWidth &&
    range.minHeight === DEFAULT_CARD_SIZE_RANGE.minHeight &&
    range.maxHeight === DEFAULT_CARD_SIZE_RANGE.maxHeight
  )
}

export function cardSizeRangeKey(range: CardSizeRange): string {
  return `${range.minWidth}x${range.maxWidth}x${range.minHeight}x${range.maxHeight}`
}

export function parseCardSizeRange(raw: string | null): CardSizeRange {
  if (!raw) return DEFAULT_CARD_SIZE_RANGE
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object') return DEFAULT_CARD_SIZE_RANGE
    const candidate = parsed as Partial<CardSizeRange>
    if (
      typeof candidate.minWidth !== 'number' ||
      typeof candidate.maxWidth !== 'number'
    ) {
      return DEFAULT_CARD_SIZE_RANGE
    }
    // Older stored values predate the height bounds; keep the chosen widths
    // and fill the historical 120px–152px height range.
    return normalizeCardSizeRange({
      minWidth: candidate.minWidth,
      maxWidth: candidate.maxWidth,
      minHeight:
        typeof candidate.minHeight === 'number'
          ? candidate.minHeight
          : DEFAULT_CARD_SIZE_RANGE.minHeight,
      maxHeight:
        typeof candidate.maxHeight === 'number'
          ? candidate.maxHeight
          : DEFAULT_CARD_SIZE_RANGE.maxHeight,
    })
  } catch {
    return DEFAULT_CARD_SIZE_RANGE
  }
}
