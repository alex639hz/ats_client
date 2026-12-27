import { Fragment, type ReactNode } from 'react'
import { formatElapsed, formatTimestamp, getStationId, stationDetailRows, type RuntimeRecord } from '../data/runtime'

// Label/value pairs as a two-column grid.
function DetailGrid({ rows, empty }: { rows: { label: string; value: string }[]; empty: string }) {
  if (rows.length === 0) return <p className="field-label">{empty}</p>
  return (
    <dl className="station-details-grid">
      {rows.map((row) => (
        <Fragment key={row.label}>
          <dt className="field-label">{row.label}</dt>
          <dd>{row.value}</dd>
        </Fragment>
      ))}
    </dl>
  )
}

interface StationDetailsProps {
  record: RuntimeRecord
  now: number
  // Extra sections rendered after the runtime ones (e.g. the control section).
  children?: ReactNode
}

// The runtime record as sub sections: main details, timing and project.
export default function StationDetails({ record, now, children }: StationDetailsProps) {
  const rows = stationDetailRows(record)
  const isProject = (label: string) => label === 'project' || label.startsWith('project.')
  const project = rows
    .filter((row) => isProject(row.label))
    .map((row) => ({ ...row, label: row.label.replace(/^project\.?/, '') || 'project' }))
  const main = rows.filter((row) => !isProject(row.label))
  if (!main.some((row) => row.label === 'station_id')) {
    main.unshift({ label: 'station_id', value: getStationId(record) })
  }
  return (
    <div className="station-sections">
      <section className="station-section" aria-label="Main details">
        <h3 className="station-section-title">Main details</h3>
        <DetailGrid rows={main} empty="No station details recorded." />
      </section>
      <section className="station-section" aria-label="Project details">
        <h3 className="station-section-title">Project</h3>
        <DetailGrid rows={project} empty="No project assigned." />
      </section>
      <section className="station-section" aria-label="Timing">
        <h3 className="station-section-title">Timing</h3>
        <DetailGrid
          rows={[
            {
              label: 'started',
              value: `${formatElapsed(record.start_time, now)} ago (${formatTimestamp(record.start_time)})`,
            },
            {
              label: 'last_ping',
              value: `${formatElapsed(record.last_ping, now)} ago (${formatTimestamp(record.last_ping)})`,
            },
          ]}
          empty=""
        />
      </section>
      {children}
    </div>
  )
}
