import { useMemo } from 'react'
import { buildDbQuery, toMongoPreview, type DateRange } from '../data/dbQuery'

interface DbQueryPanelProps {
  project: string
  phase: string
  date: DateRange
}

export default function DbQueryPanel({ project, phase, date }: DbQueryPanelProps) {
  const query = useMemo(() => buildDbQuery(project, phase, date), [project, phase, date])
  const preview = useMemo(() => toMongoPreview(query), [query])

  const dateLabel = !query.date
    ? 'any date'
    : query.date.from === query.date.to
      ? query.date.from
      : `${query.date.from} to ${query.date.to}`

  return (
    <div>
      <div className="report-header">
        <h1>DB query</h1>
        <p>The database query for the project, phase and date selected in the top bar.</p>
      </div>

      <section className="dbq-section">
        <h2>Query</h2>
        <p className="records-meta">
          Project <strong>{query.project}</strong>, phase <strong>{query.phase}</strong>, date{' '}
          <strong>{dateLabel}</strong>. All three are combined with AND. Dates are whole days in
          UTC; leave “to” empty for a single day.
        </p>
        <pre className="dbq-preview">{preview}</pre>
      </section>
    </div>
  )
}
