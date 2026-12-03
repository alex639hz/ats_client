import { useEffect, useState } from 'react'
import { fetchLogs, getLogDetails, type LogRecord } from '../data/logs'
import { formatTimestamp } from '../data/runtime'

interface LogViewProps {
  stationId: string
}

// How often the log collection is re-queried.
const POLL_MS = 2_000

// Render with key={stationId} so state resets when the station changes.
export default function LogView({ stationId }: LogViewProps) {
  const [includeHeartbeat, setIncludeHeartbeat] = useState(false)
  // null = not loaded yet.
  const [records, setRecords] = useState<LogRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    // The next poll is scheduled after the previous one ends, so requests never overlap.
    async function refresh() {
      try {
        const docs = await fetchLogs(stationId, includeHeartbeat, controller.signal)
        if (controller.signal.aborted) return
        setRecords(docs)
        setError(null)
      } catch (err) {
        if (controller.signal.aborted) return
        setError(err instanceof Error ? err.message : String(err))
      }
      timer = setTimeout(() => void refresh(), POLL_MS)
    }

    void refresh()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [stationId, includeHeartbeat])

  return (
    <section className="log-view">
      <div className="log-header">
        <h2>Log</h2>
        <label className="field-label">
          <input
            type="checkbox"
            checked={includeHeartbeat}
            onChange={(e) => setIncludeHeartbeat(e.target.checked)}
          />{' '}
          Show heartbeat
        </label>
        {records !== null && records.length > 0 && (
          <span className="field-label">Latest {records.length} entries, newest first</span>
        )}
      </div>

      {error && <p className="error">Could not load the log: {error}</p>}

      {records === null ? (
        !error && <p className="field-label">Loading log…</p>
      ) : records.length === 0 ? (
        <p className="field-label">No log entries for station {stationId}.</p>
      ) : (
        <div className="report-table-wrap log-table-wrap" tabIndex={0} role="region" aria-label="Station log">
          <table className="report-table log-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Level</th>
                <th>Logger</th>
                <th>Procedure</th>
                <th>Step</th>
                <th>Message</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => {
                const details = getLogDetails(r)
                return (
                  <tr key={r._id}>
                    <td title={r.time}>{formatTimestamp(r.time)}</td>
                    <td className={`log-level log-${r.level.toLowerCase()}`}>{r.level}</td>
                    <td>{r.logger}</td>
                    <td>{details.proc || '—'}</td>
                    <td>{details.step || '—'}</td>
                    <td className="log-message">{details.message || '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}
