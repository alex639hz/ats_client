import { useEffect, useState } from 'react'
import { sendValidationCommand, type ValidationAction } from '../data/framework'
import { fetchRuntimeRecords, formatTimestamp, getStationId, isAlive, type RuntimeRecord } from '../data/runtime'

interface StationOverviewProps {
  onOpenStation: (id: string) => void
}

// How often the runtime collection is re-queried to refresh the station list.
const POLL_MS = 5_000

// A station that stopped pinging is disconnected; otherwise it is processing
// while is_validating is true, and idle the rest of the time.
type StationStatus = 'disconnected' | 'processing' | 'idle'

const STATUS_LABELS: Record<StationStatus, string> = {
  disconnected: 'Disconnected',
  processing: 'Processing',
  idle: 'Idle',
}

// Polling while a command waits for the station to confirm it.
const WAITING_POLL_MS = 1_000
// Give up waiting for confirmation after this long.
const CONFIRM_TIMEOUT_MS = 20_000

// 'sending': the HTTP request is in flight. 'confirming': the station accepted it, and the
// engine applies it on its next loop; we wait for the heartbeat to report the new state.
interface PendingCommand {
  action: ValidationAction
  phase: 'sending' | 'confirming'
  since: number
}

// is_validating value that confirms each command took effect.
const EXPECT_VALIDATING: Record<ValidationAction, boolean> = {
  start: true,
  stop: false,
  terminate: false,
}

// Shown once the station confirms a command.
const ACTION_DONE: Record<ValidationAction, string> = {
  start: 'validation started.',
  stop: 'validation stopped.',
  terminate: 'validation terminated.',
}

const ACTION_PENDING: Record<ValidationAction, string> = {
  start: 'Starting…',
  stop: 'Stopping…',
  terminate: 'Terminating…',
}

export default function StationOverview({ onOpenStation }: StationOverviewProps) {
  const [records, setRecords] = useState<RuntimeRecord[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null)

  // Station id -> the command in flight for it, so each row's buttons lock on their own.
  // A command stays pending from the click until the station's runtime record shows its
  // effect (or CONFIRM_TIMEOUT_MS passes), not just until the HTTP request returns.
  const [pending, setPending] = useState<Record<string, PendingCommand>>({})
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // Ticks every second while a command is pending, for the elapsed-time label and the timeout.
  const [now, setNow] = useState(() => Date.now())
  const waiting = Object.keys(pending).length > 0

  // Polls every POLL_MS, or every WAITING_POLL_MS while a command waits for confirmation.
  // Re-runs (and so refreshes at once) when waiting starts or ends.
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
    const timer = setInterval(
      () => {
        setNow(Date.now())
        void refresh()
      },
      waiting ? WAITING_POLL_MS : POLL_MS,
    )
    return () => {
      cancelled = true
      clearInterval(timer)
    }
  }, [waiting])

  // Settle pending commands once the station reports the expected state, or give up.
  useEffect(() => {
    if (!records) return
    const done: string[] = []
    for (const [id, cmd] of Object.entries(pending)) {
      if (cmd.phase !== 'confirming') continue
      const record = records.find((r) => getStationId(r) === id)
      const validating = record?.is_validating === true
      if (validating === EXPECT_VALIDATING[cmd.action]) {
        done.push(id)
        setMessage({ ok: true, text: `${id}: ${ACTION_DONE[cmd.action]}` })
      } else if (now - cmd.since > CONFIRM_TIMEOUT_MS) {
        done.push(id)
        setMessage({
          ok: false,
          text: `${id}: the station accepted the ${cmd.action} command but did not confirm it within ${
            CONFIRM_TIMEOUT_MS / 1000
          } s.`,
        })
      }
    }
    if (done.length > 0) {
      setPending((p) => {
        const next = { ...p }
        for (const id of done) delete next[id]
        return next
      })
    }
  }, [records, now, pending])

  async function runValidationCommand(stationId: string, action: ValidationAction) {
    if (
      action === 'terminate' &&
      !window.confirm(`Terminate the validation on ${stationId}? The current run is ended, not paused.`)
    ) {
      return
    }
    const since = Date.now()
    setNow(since)
    setPending((p) => ({ ...p, [stationId]: { action, phase: 'sending', since } }))
    setMessage(null)
    try {
      await sendValidationCommand(action, stationId)
      setPending((p) => ({ ...p, [stationId]: { action, phase: 'confirming', since } }))
    } catch (err) {
      const text = err instanceof Error ? err.message : String(err)
      setMessage({ ok: false, text: `${stationId}: could not ${action} the validation: ${text}` })
      setPending(({ [stationId]: _, ...rest }) => rest)
    }
  }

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

      {message && <p className={message.ok ? 'success' : 'error'}>{message.text}</p>}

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
                  <th>Station Control</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {records.length === 0 ? (
                  <tr>
                    <td colSpan={6}>No stations found in the runtime collection.</td>
                  </tr>
                ) : (
                  records.map((r) => {
                    const id = getStationId(r)
                    // === true: on a lookup error the heartbeat stores an error string here.
                    const validating = r.is_validating === true
                    const status: StationStatus = !isAlive(r)
                      ? 'disconnected'
                      : validating
                        ? 'processing'
                        : 'idle'
                    const cmd = pending[id]
                    const busy = cmd?.action
                    const offline = status === 'disconnected'
                    const elapsed = cmd ? `${Math.max(0, Math.floor((now - cmd.since) / 1000))}s` : ''
                    return (
                      <tr key={r._id}>
                        <td>{id}</td>
                        <td title={r.start_time}>{formatTimestamp(r.start_time)}</td>
                        <td title={r.last_ping}>{formatTimestamp(r.last_ping)}</td>
                        <td>
                          {cmd ? (
                            <span
                              className="status-badge status-pending"
                              title={cmd.phase === 'sending' ? 'Sending the command…' : 'Waiting for the station to confirm…'}
                            >
                              <span className="spinner" aria-hidden="true" />
                              {ACTION_PENDING[cmd.action]} {elapsed}
                            </span>
                          ) : (
                            <span className={`status-badge status-${status}`}>{STATUS_LABELS[status]}</span>
                          )}
                        </td>
                        <td>
                          <div className="row-actions">
                            <button
                              type="button"
                              className={`btn ${validating ? 'btn-danger' : 'btn-primary'}`}
                              disabled={offline || busy !== undefined}
                              onClick={() => void runValidationCommand(id, validating ? 'stop' : 'start')}
                            >
                              {busy === 'start' || busy === 'stop' ? (
                                <>
                                  <span className="spinner" aria-hidden="true" />
                                  {ACTION_PENDING[busy]}
                                </>
                              ) : validating ? (
                                'Stop'
                              ) : (
                                'Start'
                              )}
                            </button>
                            <button
                              type="button"
                              className="btn btn-danger"
                              disabled={offline || busy !== undefined}
                              onClick={() => void runValidationCommand(id, 'terminate')}
                            >
                              {busy === 'terminate' ? (
                                <>
                                  <span className="spinner" aria-hidden="true" />
                                  {ACTION_PENDING.terminate}
                                </>
                              ) : (
                                'Terminate'
                              )}
                            </button>
                          </div>
                        </td>
                        <td>
                          <button type="button" className="btn" onClick={() => onOpenStation(id)}>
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
