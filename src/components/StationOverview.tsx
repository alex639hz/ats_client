import { useEffect, useState } from 'react'
import { fetchRuntimeRecords, isAlive, type RuntimeRecord } from '../data/runtime'

interface StationOverviewProps {
  onOpenStation: (id: string) => void
}

// How often the runtime collection is re-queried to refresh the station list.
const POLL_MS = 5_000

// Today's timestamps show only the time; older ones also show the date (local time).
function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || '—'
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString([], { hourCycle: 'h23' })
    : date.toLocaleString([], { hourCycle: 'h23' })
}

export default function StationOverview({ onOpenStation }: StationOverviewProps) {
  const [records, setRecords] = useState<RuntimeRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null)

  useEffect(() => {
    let cancelled = false
    async function refresh() {
      try {
        const docs = await fetchRuntimeRecords()
        if (cancelled) return
        setRecords(docs)
        setFetchedAt(new Date())
        setError(null)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Could not load runtime records.')
      }
    }

    void refresh()
    const timer = setInterval(() => void refresh(), POLL_MS)
    console.log("inside useEffect")
    return () => {
      cancelled = true
      clearInterval(timer)
      console.log("exit useEffect")
    }
  }, [])

  // Judge liveness as of the moment the records were fetched (keeps render pure).
  // const now = (new Date()).getTime()
  const alive = records ? records.filter((r) => isAlive(r)).length : 0

  return (
    <div>
      <div className="report-header">
        <h1>Station overview</h1>
        <p>Stations from the runtime collection and their connection status.</p>
      </div>

      <div className="records-toolbar">
        {fetchedAt && (
          <span className="field-label">Updated {fetchedAt.toLocaleTimeString([], { hourCycle: 'h23' })}</span>
        )}
        {error && <span className="field-label">Error: {error}</span>}
      </div>

      {records === null ? (
        <p className="field-label">{error ? 'Could not load stations.' : 'Loading stations…'}</p>
      ) : (
        <>
          <div className="stats">
            <div className="stat-card">
              <div className="stat-label">Stations</div>
              <div className="stat-value">{records.length}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Connected</div>
              <div className="stat-value">{alive}</div>
            </div>
            <div className="stat-card">
              <div className="stat-label">Disconnected</div>
              <div className="stat-value">{records.length - alive}</div>
            </div>
          </div>

          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Station ID</th>
                  <th>Started</th>
                  <th>Last ping</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={5}>No stations found in the runtime collection.</td>
                  </tr>
                ) : (
                  records.map((r) => {
                    const ok = isAlive(r)
                    return (
                      <tr key={r._id}>
                        {/* _id of a runtime record is the station id. */}
                        <td>{r._id}</td>
                        <td title={r.start_time}>{formatTimestamp(r.start_time)}</td>
                        <td title={r.last_ping}>{formatTimestamp(r.last_ping)}</td>
                        <td>
                          <span
                            className={`status-badge status-${ok ? 'connected' : 'disconnected'}`}
                          >
                            {ok ? 'Connected' : 'Disconnected'}
                          </span>
                        </td>
                        <td>
                          <button type="button" className="btn" onClick={() => onOpenStation(r._id)}>
                            Open
                          </button>
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}
