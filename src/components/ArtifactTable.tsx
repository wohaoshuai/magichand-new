import type { CSSProperties } from 'react'
import type { TableArtifact } from '../../shared/types'

interface ArtifactTableProps {
  artifact: TableArtifact
  compact?: boolean
}

/**
 * Compact tables use the same span grid inside a card button; focus uses the
 * full grid. No nested interactive elements or table elements violate the
 * surrounding button.
 */
export function ArtifactTable({ artifact, compact = false }: ArtifactTableProps) {
  const columnLimit = compact ? 2 : artifact.columns.length
  const rowLimit = compact ? 2 : artifact.rows.length
  const columns = artifact.columns.slice(0, columnLimit)
  const rows = artifact.rows.slice(0, rowLimit)
  const hiddenColumns = artifact.columns.length - columns.length
  const hiddenRows = artifact.rows.length - rows.length
  const style = {
    '--artifact-columns': Math.max(1, columns.length),
  } as CSSProperties

  return (
    <span
      className={`artifact-table ${compact ? 'artifact-table--compact' : 'artifact-table--full'}`}
      role="img"
      aria-label={`Table: ${artifact.title}. ${artifact.columns.length} columns, ${artifact.rows.length} rows.`}
    >
      <span className="artifact-table__grid" style={style}>
        {columns.map((column, columnIndex) => (
          <span key={`h-${columnIndex}`} className="artifact-table__cell artifact-table__cell--head">
            {column}
          </span>
        ))}
        {rows.flatMap((row, rowIndex) =>
          columns.map((_, columnIndex) => (
            <span key={`c-${rowIndex}-${columnIndex}`} className="artifact-table__cell">
              {row[columnIndex] ?? ''}
            </span>
          )),
        )}
      </span>
      {(hiddenColumns > 0 || hiddenRows > 0) && (
        <span className="artifact-table__more">
          {hiddenRows > 0 ? `+${hiddenRows} rows` : ''}
          {hiddenRows > 0 && hiddenColumns > 0 ? ' · ' : ''}
          {hiddenColumns > 0 ? `+${hiddenColumns} cols` : ''}
        </span>
      )}
    </span>
  )
}
