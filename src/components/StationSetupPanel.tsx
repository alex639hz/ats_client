import { useEffect, useState } from 'react'
import { fetchRuntimeRecords, getStationId } from '../data/runtime'
import { PHASES, PROJECTS } from '../data/dbQuery'
import {
  BOARD_TYPES,
  UNIT_TYPES,
  defaultInstruments,
  instrumentProblems,
  loadStationSetup,
  saveStationSetup,
  type StationSetup,
} from '../data/stationSetup'
import InstrumentList from './InstrumentList'
import './StationSetup.css'

function emptySetup(): StationSetup {
  return {
    project: PROJECTS[0] ?? '',
    phase: PHASES[0] ?? '',
    boardType: BOARD_TYPES[0] ?? '',
    unitType: UNIT_TYPES[0] ?? '',
    instruments: defaultInstruments(),
  }
}

// Sets up a station: which project, phase, board type and unit type it tests,
// and the instruments it tests with.
export default function StationSetupPanel() {
  // null = not loaded yet.
  const [stationIds, setStationIds] = useState<string[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [stationId, setStationId] = useState('')
  const [setup, setSetup] = useState<StationSetup>(emptySetup)
  // The setup as last saved (or loaded) for the selected station, to detect unsaved edits.
  const [saved, setSaved] = useState<StationSetup>(() => setup)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchRuntimeRecords()
      .then((docs) => {
        if (cancelled) return
        setStationIds([...new Set(docs.map(getStationId))].sort())
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setLoadError(err instanceof Error ? err.message : 'Could not load stations.')
        setStationIds([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Pick the first station once the list is loaded.
  const firstId = stationIds?.[0] ?? ''
  useEffect(() => {
    if (stationId === '' && firstId !== '') selectStation(firstId)
  }, [stationId, firstId])

  function selectStation(id: string) {
    const loaded = loadStationSetup(id) ?? emptySetup()
    setStationId(id)
    setSetup(loaded)
    setSaved(loaded)
    setMessage(null)
  }

  function update<K extends keyof StationSetup>(key: K, value: StationSetup[K]) {
    setSetup((prev) => ({ ...prev, [key]: value }))
    setMessage(null)
  }

  function save() {
    if (stationId === '' || problems.length > 0) return
    saveStationSetup(stationId, setup)
    setSaved(setup)
    setMessage({ ok: true, text: `Saved setup for ${stationId}.` })
  }

  const dirty = JSON.stringify(setup) !== JSON.stringify(saved)
  const problems = instrumentProblems(setup.instruments)

  // Keep the selected station listed even if it has no runtime record.
  const ids =
    stationId !== '' && !(stationIds ?? []).includes(stationId)
      ? [stationId, ...(stationIds ?? [])]
      : (stationIds ?? [])

  return (
    <div className="setup">
      <header className="setup-header">
        <h1>Station setup</h1>
        <p>Choose what the selected station is set up to test.</p>
      </header>

      <section className="setup-card">
        <div className="setup-card-header">
          <div>
            <h2 className="setup-card-title">Station</h2>
            <p className="setup-card-hint">Stations that have reported to the runtime collection.</p>
          </div>
          {stationId !== '' && (
            <span className={`setup-state${dirty ? ' setup-state-dirty' : ''}`}>
              {dirty ? 'Unsaved changes' : 'Saved'}
            </span>
          )}
        </div>
        <label htmlFor="setup-station" className="setup-label">
          Station ID
        </label>
        <select
          id="setup-station"
          className="setup-select"
          value={stationId}
          disabled={ids.length === 0}
          onChange={(e) => selectStation(e.target.value)}
        >
          {stationId === '' && (
            <option value="">{stationIds === null ? 'Loading…' : 'No stations'}</option>
          )}
          {ids.map((id) => (
            <option key={id} value={id}>
              {id}
            </option>
          ))}
        </select>
        {loadError && <p className="setup-error">Could not load stations: {loadError}</p>}
      </section>

      <form
        className="setup-card"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="setup-card-header">
          <div>
            <h2 className="setup-card-title">Test configuration</h2>
            <p className="setup-card-hint">Applies to every test run on this station.</p>
          </div>
        </div>

        <div className="setup-grid">
          <SetupField label="Project" value={setup.project} options={PROJECTS} onChange={(v) => update('project', v)} />
          <SetupField label="Phase" value={setup.phase} options={PHASES} onChange={(v) => update('phase', v)} />
          <SetupField
            label="Board type"
            value={setup.boardType}
            options={BOARD_TYPES}
            onChange={(v) => update('boardType', v)}
          />
          <SetupField
            label="Unit type"
            value={setup.unitType}
            options={UNIT_TYPES}
            onChange={(v) => update('unitType', v)}
          />
        </div>

        <div className="setup-section">
          <h3 className="setup-section-title">Instruments</h3>
          <p className="setup-card-hint">
            Two power supplies and one DMM are required; a thermal unit is optional. Click a row for its VISA
            address.
          </p>
        </div>
        <InstrumentList instruments={setup.instruments} onChange={(v) => update('instruments', v)} />

        <footer className="setup-footer">
          <div className="setup-message">
            {message && <span className={message.ok ? 'setup-success' : 'setup-error'}>{message.text}</span>}
          </div>
          <button
            type="button"
            className="setup-reset"
            disabled={!dirty}
            onClick={() => {
              setSetup(saved)
              setMessage(null)
            }}
          >
            Discard
          </button>
          <button type="submit" className="setup-save" disabled={stationId === '' || !dirty || problems.length > 0}>
            Save
          </button>
        </footer>
      </form>
    </div>
  )
}

interface SetupFieldProps {
  label: string
  value: string
  options: string[]
  onChange: (value: string) => void
}

function SetupField({ label, value, options, onChange }: SetupFieldProps) {
  const id = `setup-${label.toLowerCase().replace(/\s+/g, '-')}`
  return (
    <div className="setup-field">
      <label htmlFor={id} className="setup-label">
        {label}
      </label>
      <select id={id} className="setup-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  )
}
