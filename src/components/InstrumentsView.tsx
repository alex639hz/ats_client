import { Fragment, useEffect, useState } from 'react'
import { fetchInstruments, type Instrument } from '../data/instruments'

interface InstrumentsViewProps {
  stationId: string
}

type LoadState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; instruments: Instrument[] }

const typeLabel: Record<string, string> = {
  POWER: 'Power supply',
  DMM: 'DMM',
  SCOPE: 'Scope',
  THERMAL: 'Thermal head',
}

const fmt = (value: number | undefined, unit: string) => (value == null ? '—' : `${value} ${unit}`)

// Live measurements shown in the header of power supplies and DMMs.
function headerReadings(i: Instrument): string {
  if (i.type === 'POWER') return `${fmt(i.measured_voltage, 'V')} / ${fmt(i.measured_current, 'A')}`
  if (i.type === 'DMM') return fmt(i.measured_voltage, 'V')
  return ''
}

type InstrumentState = 'Offline' | 'Idle' | 'Active'
const STATE_CLASS: Record<InstrumentState, string> = {
  Offline: 'disconnected',
  Idle: 'idle',
  Active: 'processing',
}

// Offline: not connected. Active: power is activated. Idle: connected but not active.
function instrumentState(i: Instrument): InstrumentState {
  if (i.connected === false) return 'Offline'
  return i.active === true ? 'Active' : 'Idle'
}

// Setpoint column: the thermal unit's temperature setpoint, otherwise the configured voltage.
function headerSetpoint(i: Instrument): string {
  return i.type === 'THERMAL' ? fmt(i.setpoint, '°C') : fmt(i.voltage, 'V')
}

// Control panel rows of one instrument.
function controlRows(i: Instrument): { label: string; value: string }[] {
  if (i.type === 'THERMAL') {
    return [
      { label: 'Current temperature', value: fmt(i.temperature, '°C') },
      { label: 'Setpoint', value: fmt(i.setpoint, '°C') },
      { label: 'Sensor type', value: i.sensor ?? '—' },
    ]
  }
  if (i.type === 'DMM') return [{ label: 'Voltage', value: fmt(i.measured_voltage, 'V') }]
  if (i.type === 'POWER') {
    return [
      { label: 'Voltage', value: fmt(i.measured_voltage, 'V') },
      { label: 'Current', value: fmt(i.measured_current, 'A') },
    ]
  }
  return []
}

// Render with key={stationId} so state resets when the station changes.
export default function InstrumentsView({ stationId }: InstrumentsViewProps) {
  const [state, setState] = useState<LoadState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetchInstruments(controller.signal)
      .then((instruments) => {
        if (!controller.signal.aborted) setState({ status: 'ready', instruments })
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return
        setState({ status: 'error', message: err instanceof Error ? err.message : String(err) })
      })
    return () => controller.abort()
  }, [stationId])

  // Instrument rows whose control panel is open.
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())
  function toggle(key: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }

  function renderContent() {
    if (state.status === 'loading') return <p className="field-label">Loading instruments…</p>
    if (state.status === 'error') return <p className="error">Could not load instruments: {state.message}</p>
    if (state.instruments.length === 0) return <p className="field-label">No instruments configured.</p>

    return (
      <>
        <p className="field-label">From the connected server. The list is not filtered by station.</p>
        <div className="report-table-wrap">
          <table className="report-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Setpoint</th>
                <th>Measurement</th>
                <th>State</th>
                <th>Mode</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {/* Power supplies first; the original order is kept inside each group. */}
              {state.instruments
                .map((instrument, index) => ({ instrument, index }))
                .sort((a, b) => Number(b.instrument.type === 'POWER') - Number(a.instrument.type === 'POWER'))
                .map(({ instrument, index }) => {
                const key = `${instrument.label}-${index}`
                const open = expanded.has(key)
                const rows = controlRows(instrument)
                const state = instrumentState(instrument)
                return (
                  <Fragment key={key}>
                    <tr
                      className="station-row"
                      style={{ cursor: 'pointer' }}
                      tabIndex={0}
                      aria-expanded={open}
                      onClick={() => toggle(key)}
                      onKeyDown={(e) => {
                        if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                          e.preventDefault()
                          toggle(key)
                        }
                      }}
                    >
                      <td>{typeLabel[instrument.type] ?? instrument.type}</td>
                      <td>{headerSetpoint(instrument)}</td>
                      <td>{headerReadings(instrument)}</td>
                      <td>
                        <span className={`status-badge status-${STATE_CLASS[state]}`}>{state}</span>
                      </td>
                      <td>{instrument.virtual == null ? '—' : instrument.virtual ? 'Virtual' : 'Real'}</td>
                      <td className="accordion-cell">
                        <span className={`accordion-arrow${open ? ' open' : ''}`} aria-hidden="true" />
                      </td>
                    </tr>
                    {open && (
                      <tr className="station-details">
                        <td colSpan={6}>
                          <div className="station-sections">
                            <section className="station-section" aria-label="Instrument details">
                              <h3 className="station-section-title">Details</h3>
                              <dl className="station-details-grid">
                                {[
                                  { label: 'Label', value: instrument.label },
                                  { label: 'Model', value: instrument.model ?? '—' },
                                  { label: 'Address', value: instrument.address ?? '—' },
                                ].map((row) => (
                                  <Fragment key={row.label}>
                                    <dt className="field-label">{row.label}</dt>
                                    <dd>{row.value}</dd>
                                  </Fragment>
                                ))}
                              </dl>
                            </section>
                            <section className="station-section" aria-label="Control panel">
                              <h3 className="station-section-title">Control panel</h3>
                              {rows.length === 0 ? (
                                <p className="field-label">No controls for this instrument.</p>
                              ) : (
                                <dl className="station-details-grid">
                                  {rows.map((row) => (
                                    <Fragment key={row.label}>
                                      <dt className="field-label">{row.label}</dt>
                                      <dd>{row.value}</dd>
                                    </Fragment>
                                  ))}
                                </dl>
                              )}
                            </section>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </>
    )
  }

  return (
    <section className="instruments">
      <h2>Instruments</h2>
      {renderContent()}
    </section>
  )
}
