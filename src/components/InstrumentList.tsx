import { useState } from 'react'
import {
  INSTRUMENT_RULES,
  INSTRUMENT_TYPES,
  instrumentProblems,
  instrumentTypeLabel,
  modelsFor,
  newInstrument,
  type StationInstrument,
} from '../data/stationSetup'

interface InstrumentListProps {
  instruments: StationInstrument[]
  onChange: (instruments: StationInstrument[]) => void
}

// The station's instruments: each row picks a type and a model, and opens on click
// for its VISA address, name and serial number.
export default function InstrumentList({ instruments, onChange }: InstrumentListProps) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const problems = instrumentProblems(instruments)

  function toggle(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function patch(id: string, changes: Partial<StationInstrument>) {
    onChange(instruments.map((i) => (i.id === id ? { ...i, ...changes } : i)))
  }

  function add() {
    // Add the first type that still has room, else a power supply.
    const free = INSTRUMENT_RULES.find((r) => instruments.filter((i) => i.type === r.type).length < r.max)
    const inst = newInstrument(free?.type ?? INSTRUMENT_TYPES[0]?.type ?? '')
    onChange([...instruments, inst])
    setExpanded((prev) => new Set(prev).add(inst.id))
  }

  return (
    <div className="inst">
      <ul className="inst-rules">
        {INSTRUMENT_RULES.map(({ type, min, max }) => {
          const count = instruments.filter((i) => i.type === type).length
          const ok = count >= min && count <= max
          const need = min === max ? `${min}` : min === 0 ? `optional, max ${max}` : `${min}–${max}`
          return (
            <li key={type} className={`inst-rule${ok ? '' : ' inst-rule-bad'}`}>
              {instrumentTypeLabel(type)} {count}
              <span className="inst-rule-need"> / {need}</span>
            </li>
          )
        })}
      </ul>

      {instruments.length === 0 ? (
        <p className="inst-empty">No instruments.</p>
      ) : (
        <ul className="inst-list">
          {instruments.map((inst, index) => {
            const open = expanded.has(inst.id)
            const detailsId = `inst-details-${inst.id}`
            const models = modelsFor(inst.type)
            return (
              <li key={inst.id} className={`inst-item${open ? ' inst-item-open' : ''}`}>
                {/* The whole row toggles; the controls inside stop the click. */}
                <div className="inst-row" onClick={() => toggle(inst.id)}>
                  <button
                    type="button"
                    className="inst-toggle"
                    aria-expanded={open}
                    aria-controls={detailsId}
                    aria-label={`${open ? 'Hide' : 'Show'} details of instrument ${index + 1}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      toggle(inst.id)
                    }}
                  >
                    <span className="inst-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                  <select
                    className="setup-select inst-select"
                    aria-label={`Type of instrument ${index + 1}`}
                    value={inst.type}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const type = e.target.value
                      patch(inst.id, { type, model: modelsFor(type)[0] ?? '' })
                    }}
                  >
                    {INSTRUMENT_TYPES.map((t) => (
                      <option key={t.type} value={t.type}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <select
                    className="setup-select inst-select"
                    aria-label={`Model of instrument ${index + 1}`}
                    value={inst.model}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => patch(inst.id, { model: e.target.value })}
                  >
                    {/* Keep a saved model listed even if it left the catalog. */}
                    {inst.model !== '' && !models.includes(inst.model) && (
                      <option value={inst.model}>{inst.model}</option>
                    )}
                    {models.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                  <span className={`inst-address${inst.address ? '' : ' inst-address-missing'}`}>
                    {inst.address || 'No address'}
                  </span>
                  <button
                    type="button"
                    className="inst-remove"
                    aria-label={`Remove instrument ${index + 1}`}
                    title="Remove"
                    onClick={(e) => {
                      e.stopPropagation()
                      onChange(instruments.filter((i) => i.id !== inst.id))
                    }}
                  >
                    ×
                  </button>
                </div>

                {open && (
                  <div id={detailsId} className="inst-details">
                    <DetailField
                      id={`${inst.id}-address`}
                      label="VISA address"
                      placeholder="TCPIP0::192.168.10.101::inst0::INSTR"
                      value={inst.address}
                      onChange={(v) => patch(inst.id, { address: v })}
                      wide
                    />
                    <DetailField
                      id={`${inst.id}-name`}
                      label="Name"
                      placeholder={instrumentTypeLabel(inst.type)}
                      value={inst.name}
                      onChange={(v) => patch(inst.id, { name: v })}
                    />
                    <DetailField
                      id={`${inst.id}-serial`}
                      label="Serial number"
                      value={inst.serial}
                      onChange={(v) => patch(inst.id, { serial: v })}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      <div className="inst-actions">
        <button type="button" className="setup-reset" onClick={add}>
          + Add instrument
        </button>
        {problems.length > 0 && (
          <div className="setup-error" role="status">
            {problems.map((p) => (
              <div key={p}>{p}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

interface DetailFieldProps {
  id: string
  label: string
  value: string
  placeholder?: string
  wide?: boolean
  onChange: (value: string) => void
}

function DetailField({ id, label, value, placeholder, wide, onChange }: DetailFieldProps) {
  return (
    <div className={`setup-field${wide ? ' inst-field-wide' : ''}`}>
      <label htmlFor={id} className="setup-label">
        {label}
      </label>
      <input
        id={id}
        className="setup-input"
        value={value}
        placeholder={placeholder}
        spellCheck={false}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
