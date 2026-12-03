import { useEffect, useState } from 'react'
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
                <th>Label</th>
                <th>Type</th>
                <th>Model</th>
                <th>Address</th>
                <th>Voltage</th>
                <th>Mode</th>
              </tr>
            </thead>
            <tbody>
              {state.instruments.map((instrument, index) => (
                <tr key={`${instrument.label}-${index}`}>
                  <td>{instrument.label}</td>
                  <td>{typeLabel[instrument.type] ?? instrument.type}</td>
                  <td>{instrument.model ?? '—'}</td>
                  <td>{instrument.address ?? '—'}</td>
                  <td>{instrument.voltage == null ? '—' : `${instrument.voltage} V`}</td>
                  <td>{instrument.virtual == null ? '—' : instrument.virtual ? 'Virtual' : 'Real'}</td>
                </tr>
              ))}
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
