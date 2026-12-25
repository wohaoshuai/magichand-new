import type {
  DrawLiveCrudKind,
  DrawLiveFeedBatch,
  DrawLiveFeedRow,
  DrawLiveSource,
} from '../live-crud'

const SOURCE_LABEL: Record<DrawLiveSource, string> = {
  agent: 'AGENT',
  tree: 'TREE',
  external: 'SYNC',
  live: 'LIVE',
}

const ENTITY_LABEL: Record<DrawLiveFeedRow['entity'], string> = {
  node: '卡片',
  edge: '连线',
  graph: '图',
  document: '图表',
  layout: '布局',
}

const KIND_LABEL: Record<DrawLiveCrudKind, string> = {
  create: '新增',
  update: '更新',
  delete: '移除',
}

const KIND_SYMBOL: Record<DrawLiveCrudKind, string> = {
  create: '+',
  update: '~',
  delete: '−',
}

const MAX_ROWS = 3

/** Compact live increment feed: one glass batch per external/agent diff. */
export function DrawLiveFeed({ batches }: { batches: DrawLiveFeedBatch[] }) {
  if (batches.length === 0) return null
  return (
    <div
      className="draw-live-feed"
      data-testid="draw-live-feed"
      role="status"
      aria-live="polite"
    >
      {batches.map((batch) => {
        const rows = batch.rows.slice(0, MAX_ROWS)
        const hidden = Math.max(0, batch.total - rows.length)
        return (
          <div
            key={batch.id}
            className={`draw-live-batch is-${batch.source}`}
            data-live-at={batch.at}
            data-live-source={batch.source}
          >
            <div className="draw-live-batch__head">
              <span className="draw-live-batch__spark" aria-hidden="true" />
              <span className="draw-live-batch__label">LIVE</span>
              <span className="draw-live-batch__source">{SOURCE_LABEL[batch.source]}</span>
              <span className="draw-live-batch__counts">
                {batch.counts.create > 0 && (
                  <b className="is-create">+{batch.counts.create}</b>
                )}
                {batch.counts.update > 0 && (
                  <b className="is-update">~{batch.counts.update}</b>
                )}
                {batch.counts.delete > 0 && (
                  <b className="is-delete">−{batch.counts.delete}</b>
                )}
              </span>
            </div>
            {rows.length > 0 && (
              <div className="draw-live-batch__rows">
                {rows.map((row, index) => (
                  <div
                    key={`${row.key}-${index}`}
                    className={`draw-live-row is-${row.kind}`}
                    data-live-entity={row.entity}
                  >
                    <i className="draw-live-row__mark" aria-hidden="true">
                      {KIND_SYMBOL[row.kind]}
                    </i>
                    <span className="draw-live-row__kind">{KIND_LABEL[row.kind]}</span>
                    <span className="draw-live-row__entity">{ENTITY_LABEL[row.entity]}</span>
                    <span className="draw-live-row__title">{row.title}</span>
                    {row.detail && <em className="draw-live-row__detail">{row.detail}</em>}
                  </div>
                ))}
                {hidden > 0 && (
                  <div className="draw-live-row is-more">+{hidden} 项变更</div>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
