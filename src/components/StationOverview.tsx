import { Fragment, useCallback, useEffect, useState } from 'react'
import { sendValidationCommand, type ValidationAction } from '../data/framework'
import { formatElapsed, formatTimestamp, getProject, getStationId, isAlive, stationDetailRows } from '../data/runtime'
import Toast from './Toast'
import { loadStations, useStationsList } from '../data/stations'

interface StationOverviewProps {
  onOpenStation: (id: string) => void
}

// How often the runtime collection is re-queried to refresh the station list.
const POLL_MS = 5_000

// A station that stopped pinging is disconnected; otherwise it is processing
// while is_validating is true, and idle the rest of the time.
type StationStatus = 'disconnected' | 'processing' | 'idle'

const STATUS_LABELS: Record<StationStatus, string> = {
  disconnected: 'Offline',
  processing: 'Working',
  idle: 'Online',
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

export default function StationOverview({ onOpenStation }: StationOverviewProps) {
  // The global stations_list; null = not loaded yet.
  const { list, projects, loaded, error } = useStationsList()
  // '' = all projects.
  const [projectFilter, setProjectFilter] = useState('')
  // Station list options: hide offline stations / show only stations that are working.
  const [onlineOnly, setOnlineOnly] = useState(false)
  const [workingOnly, setWorkingOnly] = useState(false)
  const records = loaded ? (projectFilter === '' ? list : list.filter((r) => getProject(r) === projectFilter)) : null
  // Station ids whose details section is open.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  // Station ids ticked in the list.
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null)

  // Station id -> the command in flight for it, so each row's buttons lock on their own.
  // A command stays pending from the click until the station's runtime record shows its
  // effect (or CONFIRM_TIMEOUT_MS passes), not just until the HTTP request returns.
  const [pending, setPending] = useState<Record<string, PendingCommand>>({})
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  // Ticks every second while a command is pending, for the elapsed-time label and the timeout.
  const [now, setNow] = useState(() => Date.now())
  const waiting = Object.keys(pending).length > 0

  // Tick every second so the elapsed times keep counting between polls.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [])

  // Polls every POLL_MS, or every WAITING_POLL_MS while a command waits for confirmation.
  // Re-runs (and so refreshes at once) when waiting starts or ends.
  useEffect(() => {
    let cancelled = false
    async function refresh() {
      try {
        await loadStations()
        if (!cancelled) setFetchedAt(new Date())
      } catch {
        // The error is exposed through useStationsList().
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

  const dismissMessage = useCallback(() => setMessage(null), [])

  async function runValidationCommand(stationId: string, action: ValidationAction, confirmed = false) {
    if (
      action === 'terminate' &&
      !confirmed &&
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

  // The stations in the list: the project's stations that pass the Station list options.
  const shown = records
    ? records.filter(
        (r) =>
          (!onlineOnly || isAlive(r)) && (!workingOnly || (isAlive(r) && r.is_validating === true)),
      )
    : []
  // Stations the control section acts on: the ticked ones that are in the current list.
  const visibleIds = shown ? shown.map(getStationId) : []
  const selectedRecords = shown ? shown.filter((r) => selected.has(getStationId(r))) : []
  // A command goes to every selected station that is connected, not busy, and not already in the
  // wanted state (start skips running stations, stop skips stations that are not running).
  function eligible(action: ValidationAction): string[] {
    return selectedRecords
      .filter((r) => {
        const id = getStationId(r)
        if (!isAlive(r) || pending[id] !== undefined) return false
        const validating = r.is_validating === true
        if (action === 'start') return !validating
        if (action === 'stop') return validating
        return true
      })
      .map(getStationId)
  }
  function runForSelected(action: ValidationAction) {
    const ids = eligible(action)
    if (ids.length === 0) return
    if (
      action === 'terminate' &&
      !window.confirm(
        `Terminate the validation on ${ids.length} station(s): ${ids.join(', ')}? The current runs are ended, not paused.`,
      )
    ) {
      return
    }
    for (const id of ids) void runValidationCommand(id, action, true)
  }

  // Judge liveness as of the moment the records were fetched (keeps render pure).
  // const now = (new Date()).getTime()
  // The stats cards count the whole list, before any filter.
  const alive = list.filter((r) => isAlive(r)).length
  // Online stations that are validating right now.
  const working = list.filter((r) => isAlive(r) && r.is_validating === true).length

  return (
    <div>
      <div className="report-header">
        <h1>Station overview</h1>
        <p>Stations from the runtime collection and their connection status.</p>
      </div>

      <Toast message={message} onDismiss={dismissMessage} />

      {records === null ? (
        <p className="field-label">{error ? 'Could not load stations.' : 'Loading stations…'}</p>
      ) : (
        <>
          <section className="control-section" aria-label="Total status">
            <div className="control-section-header">
              <h2 className="control-section-title">Total status</h2>
              {fetchedAt && (
                <span className="field-label" title={`Last updated ${fetchedAt.toLocaleTimeString([], { hourCycle: 'h23' })}`}>
                  Updated {formatElapsed(fetchedAt.toISOString(), now)} ago
                </span>
              )}
            </div>
            <div className="stats">
              <div className="stat-card">
                <div className="stat-label">Stations</div>
                <div className="stat-value">{list.length}</div>
              </div>
              <div className="stat-card" title="Online stations that are validating right now">
                <div className="stat-label">Working</div>
                <div className="stat-value">{working}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Online</div>
                <div className="stat-value">{alive}</div>
              </div>
              <div className="stat-card">
                <div className="stat-label">Offline</div>
                <div className="stat-value">{list.length - alive}</div>
              </div>
            </div>
          </section>

          <div className="station-panels">
            <div className="station-panels-left">
              <section className="control-section" aria-label="Station list">
                <h2 className="control-section-title">Station list</h2>
                <div className="control-section-body">
                  <div className="control-group" role="group" aria-label="Project">
                    <label className="field-label" htmlFor="station-project-filter">
                      Project
                    </label>
                    <select
                      id="station-project-filter"
                      className="select"
                      value={projectFilter}
                      onChange={(e) => setProjectFilter(e.target.value)}
                    >
                      <option value="">All projects</option>
                      {projects.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="control-group control-group-stacked" role="group" aria-label="Status filters">
                    <label className="field-label check-option" title="Hide stations that are offline">
                      <input
                        type="checkbox"
                        checked={onlineOnly}
                        onChange={(e) => setOnlineOnly(e.target.checked)}
                      />
                      Show online only
                    </label>
                    <label className="field-label check-option" title="Show only stations that are working (validating)">
                      <input
                        type="checkbox"
                        checked={workingOnly}
                        onChange={(e) => setWorkingOnly(e.target.checked)}
                      />
                      Show working only
                    </label>
                  </div>
                </div>
                {error && (
                  <p className="error" style={{ margin: '10px 0 0' }}>
                    Error: {error}
                  </p>
                )}
              </section>

              <section className="control-section" aria-label="Item selection">
                <div className="control-section-header">
                  <h2 className="control-section-title">Item selection</h2>
                  <span className="field-label">
                    {selectedRecords.length} of {shown.length} selected
                  </span>
                </div>
                <div className="control-section-body">
                  <div className="control-group" role="group" aria-label="Selection">
                    <button
                      type="button"
                      className="btn"
                      title="Select all stations in the list"
                      disabled={visibleIds.length === 0}
                      onClick={() => setSelected(new Set(visibleIds))}
                    >
                      Select all
                    </button>
                    <button
                      type="button"
                      className="btn"
                      title="Clear the selection"
                      disabled={selectedRecords.length === 0}
                      onClick={() => setSelected(new Set())}
                    >
                      Unselect all
                    </button>
                  </div>
                </div>
              </section>
            </div>

            <section className="control-section" aria-label="Station control">
              <div className="control-section-header">
                <h2 className="control-section-title">Station control</h2>
                <span className="field-label" title="Start, Stop and Terminate act on the selected stations">
                  {selectedRecords.length} selected
                </span>
              </div>
              <div className="control-section-body">
                <div className="control-group" role="group" aria-label="Validation control">
                  <button
                    type="button"
                    className="btn btn-primary"
                    title="Start/continue validation"
                    disabled={eligible('start').length === 0}
                    onClick={() => runForSelected('start')}
                  >
                    Start
                  </button>
                  <button
                    type="button"
                    className="btn"
                    title="Pause validation"
                    disabled={eligible('stop').length === 0}
                    onClick={() => runForSelected('stop')}
                  >
                    Stop
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    title="Terminate validation"
                    disabled={eligible('terminate').length === 0}
                    onClick={() => runForSelected('terminate')}
                  >
                    Terminate
                  </button>
                </div>
              </div>
            </section>
          </div>

          <div className="report-table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th aria-label="Selected"></th>
                  <th>Station ID</th>
                  <th>Last ping</th>
                  <th>Status</th>
                  <th></th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr>
                    <td colSpan={6}>{onlineOnly || workingOnly
                      ? 'No stations match the list options.'
                      : projectFilter === ''
                        ? 'No stations found in the runtime collection.'
                        : `No stations for project ${projectFilter}.`}</td>
                  </tr>
                ) : (
                  shown.map((r) => {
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
                    const open = expanded.has(id)
                    return (
                      <Fragment key={r._id}>
                      <tr
                        className="station-row"
                        onClick={() => toggleExpanded(id)}
                        aria-expanded={open}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                            e.preventDefault()
                            toggleExpanded(id)
                          }
                        }}
                        style={{ cursor: 'pointer' }}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select station ${id}`}
                            checked={selected.has(id)}
                            onChange={() => toggleSelected(id)}
                          />
                        </td>
                        <td>
                          {id}
                        </td>
                        <td title={formatTimestamp(r.last_ping)}>{formatElapsed(r.last_ping, now)} ago</td>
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
                          <button
                            type="button"
                            className="btn"
                            onClick={(e) => {
                              e.stopPropagation()
                              onOpenStation(id)
                            }}
                          >
                            Open Station Panel
                          </button>
                        </td>
                        <td className="accordion-cell">
                          <span className={`accordion-arrow${open ? ' open' : ''}`} aria-hidden="true" />
                        </td>
                      </tr>
                      {open && (
                        <tr className="station-details">
                          <td colSpan={6}>
                            {(() => {
                              const rows = stationDetailRows(r)
                              const project = rows
                                .filter((row) => row.label.startsWith('project.') || row.label === 'project')
                                .map((row) => ({ ...row, label: row.label.replace(/^project\.?/, '') || 'project' }))
                              const main = rows.filter((row) => !(row.label.startsWith('project.') || row.label === 'project'))
                              if (!main.some((row) => row.label === 'station_id')) main.unshift({ label: 'station_id', value: id })
                              return (
                                <div className="station-sections">
                                  <section className="station-section" aria-label="Main details">
                                    <h3 className="station-section-title">Main details</h3>
                                    <DetailGrid rows={main} empty="No station details recorded." />
                                  </section>
                                  <section className="station-section" aria-label="Timing">
                                    <h3 className="station-section-title">Timing</h3>
                                    <DetailGrid
                                      rows={[
                                        {
                                          label: 'started',
                                          value: `${formatElapsed(r.start_time, now)} ago (${formatTimestamp(r.start_time)})`,
                                        },
                                        {
                                          label: 'last_ping',
                                          value: `${formatElapsed(r.last_ping, now)} ago (${formatTimestamp(r.last_ping)})`,
                                        },
                                      ]}
                                      empty=""
                                    />
                                  </section>
                                  <section className="station-section" aria-label="Project details">
                                    <h3 className="station-section-title">Project</h3>
                                    <DetailGrid rows={project} empty="No project assigned." />
                                  </section>
                                  <section className="station-section" aria-label="Station control">
                                    <h3 className="station-section-title">Control</h3>
                                    <div className="row-actions">
                                      <button
                                        type="button"
                                        className={`btn ${validating ? 'btn-danger' : 'btn-primary'}`}
                                        title={validating ? 'Pause validation' : 'Start/continue validation'}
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
                                        title="Terminate validation"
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
                                  </section>
                                </div>
                              )
                            })()}
                          </td>
                        </tr>
                      )}
                      </Fragment>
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
