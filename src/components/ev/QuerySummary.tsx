import type { ReportData } from '../../ev/types'
import { OP_LABELS } from '../../ev/query'

// One line describing the query a report was built from.
export function QuerySummary({ report }: { report: ReportData }) {
  const q = report.query
  const date = !q.date ? 'any date' : !q.date.to || q.date.to === q.date.from ? q.date.from : `${q.date.from} to ${q.date.to}`
  return (
    <p className="ev-query-line">
      <span className="ev-pill">{q.source === 'demo' ? 'Demo data' : 'Database'}</span>
      <span>Project <strong>{q.project || 'any'}</strong></span>
      <span>Phase <strong>{q.phase || 'any'}</strong></span>
      <span>
        Date <strong>{date}</strong>
      </span>
      {q.rows.map((r, i) => (
        <span key={i} className="ev-pill ev-pill-muted">
          {r.field} {OP_LABELS[r.op]} {r.op === 'EXISTS' ? (r.value.trim().toLowerCase() === 'false' ? 'no' : 'yes') : r.value}
        </span>
      ))}
    </p>
  )
}
