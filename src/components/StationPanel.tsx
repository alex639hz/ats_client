import { useEffect, useState } from 'react'
import { sendFrameworkCommand, type FrameworkAction } from '../data/framework'
import { formatElapsed, formatTimestamp, getStationId, isAlive } from '../data/runtime'
import { loadStations, stationIdsOf, useStationsList } from '../data/stations'
import StationDetails from './StationDetails'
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
  // The global stations_list; null = not loaded yet.
  const { list, loaded, error: statusError } = useStationsList()
  const records = loaded ? list : null

  // Ticks every second so the elapsed times in the details keep counting between polls.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])

  // Keep stations_list fresh while this panel is open.
  useEffect(() => {
    const timer = setInterval(() => void loadStations().catch(() => {}), STATUS_POLL_MS)
    return () => clearInterval(timer)
  }, [])

  // Records come sorted by last_ping, newest first.
  const defaultId = records && records.length > 0 ? getStationId(records[0]) : null
  useEffect(() => {
    if (stationId === null && defaultId !== null) onSelectStation(defaultId)
  }, [stationId, defaultId, onSelectStation])

  // Sorted by id so the selector order does not change with every heartbeat.
  const stationIds = stationIdsOf(records ?? [])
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
        {/* {<label htmlFor="station-select" className="field-label">
          Station
        </label>} */}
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

      <div style={{ marginBottom: 16 }}>
        {records === null && statusError === null ? (
          <span className="field-label">Checking…</span>
        ) : (
          <span className={`status-badge status-${connected ? 'connected' : 'disconnected'}`}>
            {connected ? 'Online' : 'Offline'}
          </span>
        )}
      </div>

      {message && <p className={message.ok ? 'success' : 'error'}>{message.text}</p>}
      {statusError && <p className="error">Status check failed: {statusError}</p>}

      <div className="stat-card" style={{ marginBottom: 16 }}>
        <dl className="info-grid">
          <dt>Station ID</dt>
          <dd>{stationId ?? '—'}</dd>
          <dt>Started</dt>
          <dd>{record ? `${formatElapsed(record.start_time, now)} ago (${formatTimestamp(record.start_time)})` : '—'}</dd>
          <dt>Last ping</dt>
          <dd>{record ? `${formatElapsed(record.last_ping, now)} ago (${formatTimestamp(record.last_ping)})` : '—'}</dd>
        </dl>
      </div>

      {record && (
        <section className="control-section" aria-label="Station details">
          <h2 className="control-section-title">Station details</h2>
          <StationDetails record={record} now={now} />
        </section>
      )}

      {stationId !== null && <InstrumentsView key={stationId} stationId={stationId} />}
      {stationId !== null && <LogView key={`log-${stationId}`} stationId={stationId} />}
    </div>
  )
}
