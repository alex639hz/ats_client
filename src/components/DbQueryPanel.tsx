import { useMemo, useState } from 'react'
import {
  QUERY_PARAM_OPTIONS,
  QUERY_PARAM_TYPES,
  buildDbQuery,
  newQueryParam,
  toMongoPreview,
  type QueryParam,
  type QueryParamType,
} from '../data/dbQuery'

let nextId = 1
function newParam(type: QueryParamType): QueryParam {
  return newQueryParam(`param-${nextId++}`, type)
}

export default function DbQueryPanel() {
  const [params, setParams] = useState<QueryParam[]>([])

  const query = useMemo(() => buildDbQuery(params), [params])
  const preview = useMemo(() => toMongoPreview(query), [query])

  function addParam() {
    setParams((prev) => [...prev, newParam('project')])
  }

  function changeType(id: string, type: QueryParamType) {
    setParams((prev) => prev.map((p) => (p.id === id ? newQueryParam(id, type) : p)))
  }

  function updateParam(id: string, changes: Partial<Omit<QueryParam, 'id'>>) {
    setParams((prev) => prev.map((p) => (p.id === id ? { ...p, ...changes } : p)))
  }

  function removeParam(id: string) {
    setParams((prev) => prev.filter((p) => p.id !== id))
  }

  return (
    <div>
      <div className="report-header">
        <h1>DB query</h1>
        <p>Add project, phase and date parameters to build a single database query.</p>
      </div>

      <section className="dbq-section">
        <h2>Parameters</h2>

        <div className="records-toolbar">
          <button type="button" className="btn btn-primary" onClick={addParam}>
            Add item
          </button>
          {params.length > 0 && (
            <button type="button" className="btn" onClick={() => setParams([])}>
              Clear all
            </button>
          )}
        </div>

        {params.length === 0 ? (
          <p className="records-meta">No parameters yet. Click “Add item”, then choose its type.</p>
        ) : (
          <ul className="dbq-list">
            {params.map((p, i) => (
              <li className="dbq-item" key={p.id}>
                <span className="dbq-index">{i + 1}</span>
                <select
                  className="select dbq-type-select"
                  aria-label={`Item ${i + 1} type`}
                  value={p.type}
                  onChange={(e) => changeType(p.id, e.target.value as QueryParamType)}
                >
                  {QUERY_PARAM_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
                {p.type === 'date' ? (
                  <div className="dbq-value dbq-date-range">
                    <input
                      type="date"
                      className="input"
                      aria-label={`Item ${i + 1} from date`}
                      value={p.from}
                      onChange={(e) => updateParam(p.id, { from: e.target.value })}
                    />
                    <span className="dbq-date-sep">to</span>
                    <input
                      type="date"
                      className="input"
                      aria-label={`Item ${i + 1} to date (optional)`}
                      value={p.to}
                      min={p.from || undefined}
                      onChange={(e) => updateParam(p.id, { to: e.target.value })}
                    />
                    {p.to && (
                      <button
                        type="button"
                        className="btn"
                        aria-label={`Clear end date of item ${i + 1}`}
                        onClick={() => updateParam(p.id, { to: '' })}
                      >
                        Single day
                      </button>
                    )}
                  </div>
                ) : (
                  <select
                    className="select dbq-value"
                    aria-label={`Item ${i + 1} value`}
                    value={p.value}
                    onChange={(e) => updateParam(p.id, { value: e.target.value })}
                  >
                    {QUERY_PARAM_OPTIONS[p.type].map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="btn"
                  aria-label={`Remove item ${i + 1}`}
                  onClick={() => removeParam(p.id)}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="dbq-section">
        <h2>Query</h2>
        <p className="records-meta">
          {query.projects.length} project(s), {query.phases.length} phase(s),{' '}
          {query.dates.length} date range(s). Values of the same type are combined with OR;
          different types are combined with AND. Dates are whole days in UTC; leave “to” empty for
          a single day.
        </p>
        <pre className="dbq-preview">{preview}</pre>
      </section>
    </div>
  )
}
