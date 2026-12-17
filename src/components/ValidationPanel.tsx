import { useEffect, useState, type ReactNode } from 'react'
import {
  buildTestRequests,
  loadTestsOnStation,
  loadValidationOptions,
  nextItemId,
  type Corner,
  type ExecutedTest,
  type ExecutionStatus,
  type Station,
  type ValidationItem,
  type ValidationOptions,
  type ValidationState,
} from '../data/validation'

interface ValidationPanelProps {
  value: ValidationState
  onChange: (next: ValidationState) => void
}

interface CheckGroupProps {
  legend: string
  options: { value: string; label: string }[]
  selected: string[]
  onChange: (next: string[]) => void
  // When set, the options sit in a scrollable box of this many rows that the user can resize.
  visibleRows?: number
}

// Height of one option row in the list box (checkbox row plus its padding), in px.
const OPTION_ROW_PX = 30

// Multi-select: any number of options, including none. Selected values keep the order of `options`.
function CheckGroup({ legend, options, selected, onChange, visibleRows }: CheckGroupProps) {
  function toggle(value: string) {
    onChange(
      options
        .map((o) => o.value)
        .filter((v) => (v === value ? !selected.includes(v) : selected.includes(v))),
    )
  }

  return (
    <div className="validation-group" role="group" aria-label={legend}>
      <div className="validation-group-header">
        <span className="validation-group-title">{legend}</span>
        <span className="validation-count">{selected.length} selected</span>
      </div>
      <div className="validation-group-actions">
        <button
          type="button"
          className="btn"
          disabled={selected.length === options.length}
          onClick={() => onChange(options.map((o) => o.value))}
        >
          All
        </button>
        <button type="button" className="btn" disabled={selected.length === 0} onClick={() => onChange([])}>
          None
        </button>
      </div>
      <div
        className={visibleRows ? 'validation-option-list' : undefined}
        style={visibleRows ? { height: visibleRows * OPTION_ROW_PX } : undefined}
      >
        {options.map((o) => (
          <label key={o.value} className="validation-option">
            <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </div>
  )
}

// A numbered card with a coloured header, used for each step of the form.
function Section({ step, title, children }: { step: number; title: string; children: ReactNode }) {
  return (
    <section className="validation-section">
      <h2 className="validation-section-title">
        <span className="validation-step">{step}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

function cornerLabel(c: Corner): string {
  return `${c.name} · ${c.voltage.toFixed(2)} V · ${c.temperature} °C`
}

interface ResultDetailsProps {
  result: ExecutedTest
  index: number
  testName: string
  station: Station | undefined
  onClose: () => void
}

// Details of one executed test, shown under the results table.
function ResultDetails({ result, index, testName, station, onClose }: ResultDetailsProps) {
  const badge = STATUS_BADGE[result.status]
  const tiles: [string, ReactNode][] = [
    ['Test', testName],
    ['Station', result.station],
    ['Project', station?.project ?? '—'],
    ['Board', station?.board ?? '—'],
    ['DUT', station?.dut ?? '—'],
    ['Port', result.port ?? '—'],
    ['Lane', result.lane ?? '—'],
    ['Corner', result.corner ?? '—'],
    ['Duration', `${result.durationS} s`],
    ['Finished', new Date(result.finishedAt).toLocaleString([], { hourCycle: 'h23' })],
    ['Status', <span key="status" className={`status-badge ${badge.className}`}>{badge.label}</span>],
  ]

  return (
    <div className="validation-result-details">
      <div className="validation-result-details-header">
        <h3>Test details · #{index}</h3>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
      <div className="validation-details">
        {tiles.map(([label, content]) => (
          <div key={label} className="validation-detail">
            <div className="validation-detail-label">{label}</div>
            <div className="validation-detail-value">{content}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

// Existing status badge classes: connected = pass, disconnected = fail, maintenance = error.
const STATUS_BADGE: Record<ExecutionStatus, { label: string; className: string }> = {
  pass: { label: 'Pass', className: 'status-connected' },
  fail: { label: 'Fail', className: 'status-disconnected' },
  error: { label: 'Error', className: 'status-maintenance' },
}

export default function ValidationPanel({ value, onChange }: ValidationPanelProps) {
  const [options, setOptions] = useState<ValidationOptions | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Ids of the list rows that are ticked. Kept only while the rows exist (see selectedIds).
  const [selected, setSelected] = useState<number[]>([])
  const [runMessage, setRunMessage] = useState<{ text: string; isError: boolean } | null>(null)
  // True while the tests are being sent to the server.
  const [sending, setSending] = useState(false)
  // The executed test whose details are open, if any.
  const [openResultId, setOpenResultId] = useState<number | null>(null)

  useEffect(() => {
    let cancelled = false
    loadValidationOptions()
      .then((loaded) => {
        if (!cancelled) setOptions(loaded)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load the options.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const header = (
    <div className="report-header">
      <h1>Validation</h1>
      <p>Build the list of silicon validation tests to execute.</p>
    </div>
  )

  if (options === null) {
    return (
      <div>
        {header}
        <p className={error ? 'error' : 'field-label'}>{error ?? 'Loading options…'}</p>
      </div>
    )
  }

  const station = options.stations.find((s) => s.id === value.station)
  const testName = (id: string) => options.tests.find((t) => t.id === id)?.name ?? id
  const stationDetails = (id: string) => options.stations.find((s) => s.id === id)
  const canAdd = station !== undefined && value.test !== ''
  // Only ids that still belong to a row count as selected.
  const selectedIds = selected.filter((id) => value.items.some((i) => i.id === id))
  const allSelected = value.items.length > 0 && selectedIds.length === value.items.length
  const openResult = value.results.find((r) => r.id === openResultId)

  function patch(changes: Partial<ValidationState>) {
    onChange({ ...value, ...changes })
  }

  function addItem() {
    if (!station || !value.test) return
    // One test for every combination of the selected port, lane and corner (port outermost).
    // An empty selection adds no dimension, so it is represented by a single null.
    const ports: (string | null)[] = value.ports.length > 0 ? value.ports : [null]
    const lanes: (string | null)[] = value.lanes.length > 0 ? value.lanes : [null]
    const corners: (string | null)[] = value.corners.length > 0 ? value.corners : [null]
    const added: ValidationItem[] = []
    let id = nextItemId(value.items)
    for (const port of ports) {
      for (const lane of lanes) {
        for (const corner of corners) {
          added.push({ id: id++, station: station.id, test: value.test, port, lane, corner })
        }
      }
    }
    onChange({
      ...value,
      // Ports, lanes and corners are reset for the next test; the station is kept.
      ports: [],
      lanes: [],
      corners: [],
      items: [...value.items, ...added],
    })
    setRunMessage(null)
  }

  function toggleRow(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  function toggleAll() {
    setSelected(allSelected ? [] : value.items.map((i) => i.id))
  }

  function deleteSelected() {
    patch({ items: value.items.filter((i) => !selectedIds.includes(i.id)) })
    setSelected([])
  }

  function clearList() {
    patch({ items: [] })
    setSelected([])
  }

  // Sends the ticked tests, or the whole list when nothing is ticked, to the server
  // (POST /station/load-tests) as an array of test objects.
  async function executeTests() {
    if (!options || sending) return
    const targets = selectedIds.length > 0 ? value.items.filter((i) => selectedIds.includes(i.id)) : value.items
    const tests = buildTestRequests(targets, options)
    setSending(true)
    setRunMessage(null)
    try {
      await loadTestsOnStation(tests)
      setRunMessage({
        text: `Sent ${tests.length} test(s) (${selectedIds.length > 0 ? 'selected' : 'whole list'}) to the server.`,
        isError: false,
      })
    } catch (err) {
      setRunMessage({
        text: `Could not send the tests: ${err instanceof Error ? err.message : String(err)}`,
        isError: true,
      })
    } finally {
      setSending(false)
    }
  }

  return (
    <div>
      {header}

      <Section step={1} title="Station">
        <div className="validation-field">
          <label className="field-label" htmlFor="validation-station">
            Station
          </label>
          <select
            id="validation-station"
            className="select"
            value={value.station}
            disabled={options.stations.length === 0}
            onChange={(e) => patch({ station: e.target.value })}
          >
            <option value="">Select a station</option>
            {options.stations.map((s) => (
              <option key={s.id} value={s.id}>
                {s.id}
              </option>
            ))}
          </select>
        </div>

        {station ? (
          <div className="validation-details">
            <div className="validation-detail">
              <div className="validation-detail-label">Project</div>
              <div className="validation-detail-value">{station.project}</div>
            </div>
            <div className="validation-detail">
              <div className="validation-detail-label">Board</div>
              <div className="validation-detail-value">{station.board}</div>
            </div>
            <div className="validation-detail">
              <div className="validation-detail-label">DUT</div>
              <div className="validation-detail-value">{station.dut}</div>
            </div>
          </div>
        ) : (
          <p className="field-label">Choose a station to see its project, board and DUT.</p>
        )}
      </Section>

      <Section step={2} title="Test">
        <div className="validation-field">
          <label className="field-label" htmlFor="validation-test">
            Silicon validation test
          </label>
          <select
            id="validation-test"
            className="select"
            value={value.test}
            disabled={options.tests.length === 0}
            onChange={(e) => patch({ test: e.target.value })}
          >
            <option value="">Select a test</option>
            {options.tests.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </Section>

      <Section step={3} title="Ports, lanes and corners">
        <p className="field-label validation-intro">
          Select any number, or none. One test is added for every combination.
        </p>
        <div className="validation-groups">
          <CheckGroup
            legend="Ports"
            options={options.ports.map((p) => ({ value: p, label: p }))}
            selected={value.ports}
            onChange={(ports) => patch({ ports })}
            visibleRows={4}
          />
          <CheckGroup
            legend="Lanes"
            options={options.lanes.map((l) => ({ value: l, label: l }))}
            selected={value.lanes}
            onChange={(lanes) => patch({ lanes })}
            visibleRows={4}
          />
          <CheckGroup
            legend="Corners"
            options={options.corners.map((c) => ({ value: c.name, label: cornerLabel(c) }))}
            selected={value.corners}
            onChange={(corners) => patch({ corners })}
            visibleRows={4}
          />
        </div>

        <div className="validation-add">
          <button type="button" className="btn btn-primary validation-add-button" disabled={!canAdd} onClick={addItem}>
            Add to list
          </button>
          {!canAdd && <span className="field-label">Choose a station and a test to add it.</span>}
        </div>
      </Section>

      <Section step={4} title="Test list">
        <div className="validation-toolbar">
          <button
            type="button"
            className="btn btn-primary"
            disabled={value.items.length === 0 || sending}
            onClick={() => void executeTests()}
          >
            {sending ? 'Sending…' : 'Execute tests'}
          </button>
          <span className="validation-toolbar-sep" aria-hidden="true" />
          <button type="button" className="btn" disabled={value.items.length === 0} onClick={toggleAll}>
            {allSelected ? 'Clear selection' : 'Select all'}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={selectedIds.length === 0}
            onClick={deleteSelected}
          >
            Delete selected ({selectedIds.length})
          </button>
          <button type="button" className="btn" disabled={value.items.length === 0} onClick={clearList}>
            Clear list
          </button>
          <span className="field-label validation-toolbar-count">{value.items.length} test(s)</span>
        </div>

        {runMessage && <p className={runMessage.isError ? 'error' : 'success'}>{runMessage.text}</p>}

        <div className="report-table-wrap">
          <table className="report-table validation-table">
            <thead>
              <tr>
                <th className="validation-check-cell">
                  <input
                    type="checkbox"
                    aria-label="Select all tests"
                    checked={allSelected}
                    disabled={value.items.length === 0}
                    onChange={toggleAll}
                  />
                </th>
                <th>#</th>
                <th>Station</th>
                <th>Project</th>
                <th>Board</th>
                <th>DUT</th>
                <th>Test</th>
                <th>Port</th>
                <th>Lane</th>
                <th>Corner</th>
              </tr>
            </thead>
            <tbody>
              {value.items.length === 0 ? (
                <tr>
                  <td colSpan={10}>No tests in the list yet.</td>
                </tr>
              ) : (
                value.items.map((item, index) => {
                  const details = stationDetails(item.station)
                  const isSelected = selectedIds.includes(item.id)
                  return (
                    <tr
                      key={item.id}
                      className={isSelected ? 'validation-row-selected' : undefined}
                      onClick={() => toggleRow(item.id)}
                    >
                      <td className="validation-check-cell">
                        <input
                          type="checkbox"
                          aria-label={`Select test ${index + 1}`}
                          checked={isSelected}
                          onChange={() => toggleRow(item.id)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </td>
                      <td>{index + 1}</td>
                      <td>{item.station}</td>
                      <td>{details?.project ?? '—'}</td>
                      <td>{details?.board ?? '—'}</td>
                      <td>{details?.dut ?? '—'}</td>
                      <td>{testName(item.test)}</td>
                      <td>{item.port ?? '—'}</td>
                      <td>{item.lane ?? '—'}</td>
                      <td>{item.corner ?? '—'}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </Section>

      <Section step={5} title="Executed tests">
        <div className="validation-toolbar">
          <span className="field-label">{value.results.length} result(s)</span>
          <button
            type="button"
            className="btn validation-toolbar-count"
            disabled={value.results.length === 0}
            onClick={() => patch({ results: [] })}
          >
            Clear results
          </button>
        </div>

        <div className="report-table-wrap">
          <table className="report-table validation-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Finished</th>
                <th>Station</th>
                <th>Test</th>
                <th>Port</th>
                <th>Lane</th>
                <th>Corner</th>
                <th>Duration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {value.results.length === 0 ? (
                <tr>
                  <td colSpan={9}>No tests executed yet.</td>
                </tr>
              ) : (
                value.results.map((r, index) => (
                  <tr
                    key={r.id}
                    className={r.id === openResultId ? 'validation-row-selected' : undefined}
                    onClick={() => setOpenResultId(r.id === openResultId ? null : r.id)}
                  >
                    <td>{index + 1}</td>
                    <td>{new Date(r.finishedAt).toLocaleTimeString([], { hourCycle: 'h23' })}</td>
                    <td>{r.station}</td>
                    <td>{testName(r.test)}</td>
                    <td>{r.port ?? '—'}</td>
                    <td>{r.lane ?? '—'}</td>
                    <td>{r.corner ?? '—'}</td>
                    <td>{r.durationS} s</td>
                    <td>
                      <span className={`status-badge ${STATUS_BADGE[r.status].className}`}>
                        {STATUS_BADGE[r.status].label}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {openResult && (
          <ResultDetails
            result={openResult}
            index={value.results.indexOf(openResult) + 1}
            testName={testName(openResult.test)}
            station={stationDetails(openResult.station)}
            onClose={() => setOpenResultId(null)}
          />
        )}
      </Section>
    </div>
  )
}
