import { useEffect, useState } from 'react'
import { sendFrameworkCommand, type FrameworkAction } from '../data/framework'
import { fetchRuntimeRecords, formatTimestamp, getStationId, isAlive, type RuntimeRecord } from '../data/runtime'
import InstrumentsView from './InstrumentsView'
import LogView from './LogView'

interface StationPanelProps {
  // null = nothing chosen yet; the station with the latest ping is selected once loaded.
  stationId: string | null
  onSelectStation: (id: string) => void
}

// How often the runtime collection is re-queried to refresh the stations.
const STATUS_POLL_MS = 2_000

export default function StationPanel({ stationId, onSelectStation }: StationPanelProps) {
  const [pending, setPending] = useState<FrameworkAction | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // null = not loaded yet.
  const [records, setRecords] = useState<RuntimeRecord[] | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function refresh() {
      try {
        const docs = await fetchRuntimeRecords()
        if (cancelled) return
        setRecords(docs)
        setStatusError(null)
      } catch (err) {
        if (cancelled) return
        setStatusError(err instanceof Error ? err.message : 'Could not load runtime records.')
      }
    }

    void refresh()
    const timer = setInterval(() => void refresh(), STATUS_POLL_MS)
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [])

  // Records come sorted by last_ping, newest first.
  const defaultId = records && records.length > 0 ? getStationId(records[0]) : null
  useEffect(() => {
    if (stationId === null && defaultId !== null) onSelectStation(defaultId)
  }, [stationId, defaultId, onSelectStation])

  // Sorted by id so the selector order does not change with every heartbeat.
  const stationIds = [...new Set((records ?? []).map(getStationId))].sort()
  // Keep the selected station listed even if it has no runtime record.
  if (stationId !== null && !stationIds.includes(stationId)) stationIds.unshift(stationId)
  const record = records?.find((r) => getStationId(r) === stationId)
  // A failed check cannot confirm the station is alive, so it counts as disconnected.
  const connected = statusError === null && record !== undefined && isAlive(record)

  async function runCommand(action: FrameworkAction) {
    setPending(action)
    setMessage(null)
    try {
      await sendFrameworkCommand(action, 'dut_test')
      setMessage({ ok: true, text: action === 'start' ? 'Test started.' : 'Test stopped.' })
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setMessage({ ok: false, text: `Failed to ${action} test: ${text}` })
    } finally {
      setPending(null)
    }
  }

  return (
    <div>
      <div className="report-header">
        <h1>Station panel</h1>
        <p>Details for the selected station.</p>
      </div>

      <div className="records-toolbar">
        <label htmlFor="station-select" className="field-label">
          Station
        </label>
        <select
          id="station-select"
          className="select"
          value={stationId ?? ''}
          disabled={stationIds.length === 0}
          onChange={(e) => onSelectStation(e.target.value)}
        >
          {stationId === null && (
            <option value="">{records === null ? 'Loading…' : 'No stations'}</option>
          )}
          {stationIds.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-primary"
          disabled={pending !== null}
          onClick={() => void runCommand('start')}
        >
          {pending === 'start' ? 'Starting…' : 'Start'}
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={pending !== null}
          onClick={() => void runCommand('stop')}
        >
          {pending === 'stop' ? 'Stopping…' : 'Stop'}
        </button>
      </div>

      {message && <p className={message.ok ? 'success' : 'error'}>{message.text}</p>}
      {statusError && <p className="error">Status check failed: {statusError}</p>}

      <div className="stats">
        <div className="stat-card">
          <div className="stat-label">Status</div>
          <div className="stat-value">
            {records === null && statusError === null ? (
              <span className="field-label">Checking…</span>
            ) : (
              <span className={`status-badge status-${connected ? 'connected' : 'disconnected'}`}>
                {connected ? 'Connected' : 'Disconnected'}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="stat-card">
        <dl className="info-grid">
          <dt>Station ID</dt>
          <dd>{stationId ?? '—'}</dd>
          <dt>Started</dt>
          <dd>{record ? formatTimestamp(record.start_time) : '—'}</dd>
          <dt>Last ping</dt>
          <dd>{record ? formatTimestamp(record.last_ping) : '—'}</dd>
        </dl>
      </div>

      {stationId !== null && <InstrumentsView key={stationId} stationId={stationId} />}
      {stationId !== null && <LogView key={`log-${stationId}`} stationId={stationId} />}
    </div>
  )
}
