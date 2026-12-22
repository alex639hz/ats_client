import { useEffect, useMemo, useRef, useState } from 'react'
import ContextSelector from '../ContextSelector'
import type { DateRange } from '../../data/dbQuery'
import { evApi, type CheckResult, type FieldsResult } from '../../ev/client'
import {
  checkQuery,
  encodeQuery,
  filterPreview,
  normalizeQuery,
  OP_LABELS,
  OPS,
  toMongoFilter,
  type DataSource,
  type EvQuery,
  type Op,
  type QueryRow,
} from '../../ev/query'
import { downloadText } from './exportHtml'

export interface QueryDraft {
  source: DataSource
  anyDate: boolean
  rows: QueryRow[]
}

interface Props {
  project: string
  phase: string
  date: DateRange
  onProjectChange: (p: string) => void
  onPhaseChange: (p: string) => void
  onDateChange: (d: DateRange) => void
  draft: QueryDraft
  onDraftChange: (d: QueryDraft) => void
  onBuild: (q: EvQuery) => void
}

interface SavedQuery {
  name: string
  query: EvQuery
  saved_at: string
}

const STORAGE_KEY = 'ev.savedQueries'

function loadSaved(): SavedQuery[] {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
    return Array.isArray(raw) ? raw.filter((s) => s && typeof s.name === 'string' && normalizeQuery(s.query)) : []
  } catch {
    return []
  }
}

function storeSaved(list: SavedQuery[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    // Storage blocked (private window): saved queries last for this page only.
  }
}

function draftToQuery(project: string, phase: string, date: DateRange, draft: QueryDraft): EvQuery {
  return {
    source: draft.source,
    project,
    phase,
    date: draft.anyDate || !date.from ? null : { from: date.from, to: date.to },
    rows: draft.rows,
  }
}

// Value input with suggestions of the field's distinct values (fetched as you type).
function ValueInput({ source, row, onChange, id }: { source: DataSource; row: QueryRow; onChange: (v: string) => void; id: string }) {
  const [options, setOptions] = useState<string[]>([])
  const timer = useRef<number | undefined>(undefined)
  const fetchValues = (q: string) => {
    window.clearTimeout(timer.current)
    if (!/^[A-Za-z_][\w.]*$/.test(row.field)) return
    timer.current = window.setTimeout(() => {
      evApi
        .values(source, row.field, row.op === 'IN' || row.op === 'NIN' ? (q.split(',').pop() ?? '').trim() : q)
        .then((r) => setOptions(r.values))
        .catch(() => setOptions([]))
    }, 200)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const placeholder =
    row.op === 'EXISTS'
      ? 'true (or false)'
      : row.op === 'IN' || row.op === 'NIN'
        ? 'a, b, c'
        : row.op === 'MATCHES'
          ? 'text or /regex/i'
          : 'value'
  return (
    <>
      <input
        className="input ev-q-value"
        list={id}
        value={row.value}
        placeholder={placeholder}
        aria-label="Value"
        onFocus={() => fetchValues(row.value)}
        onChange={(e) => {
          onChange(e.target.value)
          fetchValues(e.target.value)
        }}
      />
      <datalist id={id}>
        {options.map((o) => (
          <option key={o} value={row.op === 'IN' || row.op === 'NIN' ? row.value.replace(/[^,]*$/, (m) => (m.startsWith(' ') ? ' ' : '') + o) : o} />
        ))}
      </datalist>
    </>
  )
}

export default function EvQueryPanel(props: Props) {
  const { project, phase, date, draft, onDraftChange, onBuild } = props
  const query = useMemo(() => draftToQuery(project, phase, date, draft), [project, phase, date, draft])
  const errors = useMemo(() => checkQuery(query), [query])
  const preview = useMemo(
    () => (errors.length ? '' : filterPreview(toMongoFilter(query), query.source === 'demo' ? 'demo' : 'test')),
    [query, errors],
  )

  const [fields, setFields] = useState<FieldsResult | null>(null)
  const [fieldsError, setFieldsError] = useState<string | null>(null)
  // A check result (or error) belongs to the query it was run for; it hides once the query changes.
  const queryKey = JSON.stringify(query)
  const [checkState, setCheckState] = useState<{ key: string; result?: CheckResult; error?: string } | null>(null)
  const [checking, setChecking] = useState(false)
  const check = checkState?.key === queryKey ? (checkState.result ?? null) : null
  const checkError = checkState?.key === queryKey ? (checkState.error ?? null) : null
  const [saved, setSaved] = useState<SavedQuery[]>(loadSaved)
  const [saveName, setSaveName] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const importRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    evApi
      .fields(draft.source)
      .then((f) => {
        if (cancelled) return
        setFields(f)
        setFieldsError(null)
      })
      .catch((e: Error) => {
        if (cancelled) return
        setFields(null)
        setFieldsError(e.message)
      })
    return () => {
      cancelled = true
    }
  }, [draft.source])

  const setRows = (rows: QueryRow[]) => onDraftChange({ ...draft, rows })
  const updateRow = (i: number, patch: Partial<QueryRow>) => setRows(draft.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  async function runCheck() {
    setChecking(true)
    const key = queryKey
    try {
      setCheckState({ key, result: await evApi.check(query) })
    } catch (e) {
      setCheckState({ key, error: (e as Error).message })
    } finally {
      setChecking(false)
    }
  }

  function applyQuery(q: EvQuery) {
    props.onProjectChange(q.project)
    props.onPhaseChange(q.phase)
    if (q.date) props.onDateChange({ from: q.date.from, to: q.date.to })
    onDraftChange({ source: q.source, anyDate: !q.date, rows: q.rows })
  }

  function save() {
    const name = saveName.trim()
    if (!name) return
    const next = [{ name, query, saved_at: new Date().toISOString() }, ...saved.filter((s) => s.name !== name)]
    setSaved(next)
    storeSaved(next)
    setSaveName('')
    setNotice(`Saved "${name}".`)
  }

  function remove(name: string) {
    const next = saved.filter((s) => s.name !== name)
    setSaved(next)
    storeSaved(next)
  }

  async function importFile(file: File) {
    try {
      const raw = JSON.parse(await file.text())
      const list: unknown[] = Array.isArray(raw) ? raw : [raw]
      const items = list
        .map((x) => {
          const o = x as { name?: unknown; query?: unknown }
          const q = normalizeQuery(o?.query ?? x)
          return q ? { name: typeof o?.name === 'string' ? o.name : file.name.replace(/\.json$/i, ''), query: q, saved_at: new Date().toISOString() } : null
        })
        .filter((x): x is SavedQuery => x !== null)
      if (items.length === 0) throw new Error('no queries found')
      const names = new Set(items.map((i) => i.name))
      const next = [...items, ...saved.filter((s) => !names.has(s.name))]
      setSaved(next)
      storeSaved(next)
      setNotice(`Imported ${items.length} quer${items.length === 1 ? 'y' : 'ies'}.`)
    } catch (e) {
      setNotice(`Could not import ${file.name}: ${(e as Error).message}. Use a file exported from this page.`)
    }
  }

  async function copyLink() {
    const url = `${location.origin}${location.pathname}#report=${encodeQuery(query)}`
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Link copied. Opening it builds this report.')
    } catch {
      setNotice(url)
    }
  }

  const fieldOptions = useMemo(() => [...(fields?.common ?? []), ...(fields?.results ?? [])], [fields])

  return (
    <div className="ev-query">
      <div className="report-header">
        <h1>Query</h1>
        <p>Choose the test documents to report on. Project, phase and dates come from the selectors below; add filters for anything else.</p>
      </div>

      <section className="ev-section">
        <div className="ev-section-head">
          <h2>Data</h2>
        </div>
        <div className="ev-seg" role="group" aria-label="Data source">
          {(
            [
              ['db', 'Database'],
              ['demo', 'Demo data'],
            ] as [DataSource, string][]
          ).map(([s, label]) => (
            <button key={s} type="button" className={draft.source === s ? 'active' : ''} onClick={() => onDraftChange({ ...draft, source: s })}>
              {label}
            </button>
          ))}
        </div>
        <p className="ev-muted ev-hint">
          {draft.source === 'db'
            ? `Reads ${fields?.source ?? 'the test collection'} (read only).`
            : 'Generated EV documents (PCIe, USB and a spec with no config file) to try the report without real data.'}
          {fieldsError && <span className="error"> {fieldsError}</span>}
        </p>

        <ContextSelector
          project={project}
          phase={phase}
          date={date}
          onProjectChange={props.onProjectChange}
          onPhaseChange={props.onPhaseChange}
          onDateChange={props.onDateChange}
        />
        <label className="ev-check">
          <input type="checkbox" checked={draft.anyDate} onChange={(e) => onDraftChange({ ...draft, anyDate: e.target.checked })} /> Any date (ignore
          the dates)
        </label>
      </section>

      <section className="ev-section">
        <div className="ev-section-head">
          <h2>Filters</h2>
          <span className="ev-muted">All filters are combined with AND.</span>
        </div>
        <datalist id="ev-field-list">
          {fieldOptions.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        {draft.rows.length === 0 && <p className="ev-muted">No extra filters.</p>}
        {draft.rows.map((row, i) => (
          <div className="ev-q-row" key={i}>
            <input
              className="input ev-q-field"
              list="ev-field-list"
              value={row.field}
              placeholder="field, e.g. spec_name"
              aria-label="Field"
              onChange={(e) => updateRow(i, { field: e.target.value.trim() })}
            />
            <select className="select ev-q-op" value={row.op} aria-label="Operator" onChange={(e) => updateRow(i, { op: e.target.value as Op })}>
              {OPS.map((op) => (
                <option key={op} value={op}>
                  {OP_LABELS[op]}
                </option>
              ))}
            </select>
            <ValueInput source={draft.source} row={row} id={`ev-values-${i}`} onChange={(value) => updateRow(i, { value })} />
            <button type="button" className="btn" aria-label={`Remove filter ${i + 1}`} onClick={() => setRows(draft.rows.filter((_, j) => j !== i))}>
              ×
            </button>
          </div>
        ))}
        <button type="button" className="btn" onClick={() => setRows([...draft.rows, { op: 'EQ', field: '', value: '' }])}>
          + Add filter
        </button>
      </section>

      {errors.length > 0 && (
        <ul className="ev-errors" role="alert">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="ev-actions ev-query-actions">
        <button type="button" className="btn" onClick={runCheck} disabled={errors.length > 0 || checking}>
          {checking ? 'Checking…' : 'Check query'}
        </button>
        <button type="button" className="btn btn-primary" onClick={() => onBuild(query)} disabled={errors.length > 0}>
          Build report
        </button>
        <button type="button" className="btn" onClick={copyLink} disabled={errors.length > 0}>
          Copy link
        </button>
      </div>

      {checkError && (
        <p className="error" role="alert">
          {checkError}
        </p>
      )}
      {check && (
        <section className="ev-section">
          <div className="ev-section-head">
            <h2>
              {check.count.toLocaleString('en-US')} matching document{check.count === 1 ? '' : 's'}
            </h2>
            <span className="ev-muted">{check.source}</span>
          </div>
          {check.count > check.limit && (
            <p className="error">
              That is above the report limit of {check.limit.toLocaleString('en-US')}. Add filters to narrow it.
            </p>
          )}
          {check.spec_names.length > 0 && (
            <div className="ev-table-wrap">
              <table className="ev-table">
                <thead>
                  <tr>
                    <th>spec_name</th>
                    <th className="ev-num">Documents</th>
                    <th>Spec file</th>
                  </tr>
                </thead>
                <tbody>
                  {check.spec_names.map((s) => (
                    <tr key={s.spec_name}>
                      <td>{s.spec_name || <em>(none)</em>}</td>
                      <td className="ev-num">{s.count.toLocaleString('en-US')}</td>
                      <td>
                        {s.has_spec ? (
                          <span className="ev-badge ev-badge-pass">✓ specs/{s.spec_name}.json</span>
                        ) : s.spec_errors ? (
                          <span className="ev-badge ev-badge-invalid">≠ specs/{s.spec_name}.json has {s.spec_errors} problem(s)</span>
                        ) : (
                          <span className="ev-badge ev-badge-no_spec">∅ no spec file: these will not be verified</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {check.records.length > 0 && (
            <details className="ev-details ev-records" open>
              <summary>
                Received records
                <span className="ev-muted">
                  {' '}
                  ({check.records.length < check.count
                    ? `first ${check.records.length.toLocaleString('en-US')} of ${check.count.toLocaleString('en-US')}`
                    : check.records.length.toLocaleString('en-US')}
                  , raw JSON)
                </span>
              </summary>
              <ol className="ev-json ev-record-list">
                {check.records.map((r, i) => (
                  <li key={i}>
                    <code>{r}</code>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      )}

      {preview && (
        <details className="ev-section ev-details">
          <summary>MongoDB filter</summary>
          <pre className="ev-json">{preview}</pre>
        </details>
      )}

      <section className="ev-section">
        <div className="ev-section-head">
          <h2>Saved queries</h2>
          <div className="ev-actions">
            <button type="button" className="btn" onClick={() => importRef.current?.click()}>
              Import JSON
            </button>
            <button
              type="button"
              className="btn"
              disabled={saved.length === 0}
              onClick={() => downloadText('ev-saved-queries.json', JSON.stringify(saved, null, 2), 'application/json')}
            >
              Export JSON
            </button>
            <input
              ref={importRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importFile(f)
                e.target.value = ''
              }}
            />
          </div>
        </div>
        <div className="ev-q-row">
          <input
            className="input"
            value={saveName}
            placeholder="Name for this query"
            aria-label="Query name"
            onChange={(e) => setSaveName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && save()}
          />
          <button type="button" className="btn" onClick={save} disabled={!saveName.trim() || errors.length > 0}>
            Save current query
          </button>
        </div>
        {notice && <p className="ev-muted ev-notice">{notice}</p>}
        {saved.length > 0 && (
          <ul className="ev-saved">
            {saved.map((s) => (
              <li key={s.name}>
                <span>
                  <strong>{s.name}</strong>{' '}
                  <span className="ev-muted">
                    {s.query.source === 'demo' ? 'demo · ' : ''}
                    {s.query.project} {s.query.phase} · {s.query.date ? `${s.query.date.from}${s.query.date.to ? ' – ' + s.query.date.to : ''}` : 'any date'} ·{' '}
                    {s.query.rows.length} filter(s)
                  </span>
                </span>
                <span className="ev-actions">
                  <button type="button" className="btn" onClick={() => applyQuery(s.query)}>
                    Load
                  </button>
                  <button type="button" className="btn" onClick={() => remove(s.name)} aria-label={`Delete ${s.name}`}>
                    Delete
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
