import { useEffect, useState } from 'react'
import { evApi } from '../../ev/client'
import type { Condition, SpecInfo } from '../../ev/types'
import { describeCheck } from '../../ev/verify'

function describeCondition(path: string, c: Condition): string {
  if (c === null || typeof c !== 'object') return `${path} = ${JSON.stringify(c)}`
  const sym: Record<string, string> = { eq: '=', ne: '≠', gt: '>', gte: '≥', lt: '<', lte: '≤', in: 'in' }
  return Object.entries(c)
    .map(([op, v]) => `${path} ${sym[op] ?? op} ${JSON.stringify(v)}`)
    .join(' and ')
}

function SpecCard({ info }: { info: SpecInfo }) {
  const spec = info.spec
  return (
    <section className="ev-section">
      <div className="ev-section-head">
        <h2>
          {info.spec_name} {info.version && <span className="ev-muted">v{info.version}</span>}
        </h2>
        {info.errors.length ? (
          <span className="ev-badge ev-badge-invalid">≠ {info.errors.length} problem(s)</span>
        ) : (
          <span className="ev-badge ev-badge-pass">✓ valid</span>
        )}
      </div>
      <p className="ev-muted">
        specs/{info.file}
        {info.description && ` · ${info.description}`}
      </p>
      {info.errors.length > 0 && (
        <>
          <p>Documents with this spec_name are not verified until these are fixed:</p>
          <ul className="ev-errors">
            {info.errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </>
      )}
      {spec && (
        <>
          {spec.key && <p className="ev-muted">One measurement = {spec.key.join(' + ')}</p>}
          <div className="ev-table-wrap">
            <table className="ev-table">
              <thead>
                <tr>
                  <th>results field</th>
                  <th>Type</th>
                  <th>Unit</th>
                  <th>Required</th>
                  <th>Expected</th>
                  <th>If not met</th>
                  <th>Description</th>
                </tr>
              </thead>
              <tbody>
                {Object.entries(spec.fields).map(([name, f]) => (
                  <tr key={name}>
                    <td>
                      <code>{name}</code>
                    </td>
                    <td>
                      {f.type}
                      {f.type === 'enum' && f.values ? ` (${f.values.join(', ')})` : ''}
                    </td>
                    <td>{f.unit ?? ''}</td>
                    <td>{f.required ? 'yes' : ''}</td>
                    <td>{describeCheck(f.check, f.unit) || <span className="ev-muted">recorded only</span>}</td>
                    <td>{f.check ? (f.severity ?? 'fail') : ''}</td>
                    <td className="ev-muted">{f.description ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {spec.overrides && spec.overrides.length > 0 && (
            <>
              <h3 className="ev-h3">Overrides (first match wins)</h3>
              <ol className="ev-overrides">
                {spec.overrides.map((o, i) => (
                  <li key={i}>
                    When {Object.entries(o.when).map(([p, c]) => describeCondition(p, c)).join(' and ')}:{' '}
                    {Object.entries(o.fields)
                      .map(([n, f]) => `${n} ${describeCheck(f.check, f.unit ?? spec.fields[n]?.unit) || JSON.stringify(f)}`)
                      .join('; ')}
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </section>
  )
}

export default function EvSpecsPanel() {
  const [specs, setSpecs] = useState<SpecInfo[] | null>(null)
  const [dir, setDir] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    evApi
      .specs()
      .then((r) => {
        if (cancelled) return
        setSpecs(r.specs)
        setDir(r.dir)
        setError(null)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
    return () => {
      cancelled = true
    }
  }, [reload])

  return (
    <div>
      <div className="report-header ev-report-header">
        <div>
          <h1>Spec configs</h1>
          <p>
            One JSON file per spec_name says which <code>results</code> fields to expect and the values that pass. Edit the files in{' '}
            <code>{dir || 'specs/'}</code>; reports use the new limits on their next build. Start each file with{' '}
            <code>"$schema": "./spec.schema.json"</code> for autocomplete and checks in VS Code.
          </p>
        </div>
        <button type="button" className="btn" onClick={() => setReload((r) => r + 1)}>
          Reload
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {specs && specs.length === 0 && <p className="ev-empty">No spec files found in {dir}. Add one, e.g. specs/my_spec.json.</p>}
      {specs?.map((s) => <SpecCard key={s.file} info={s} />)}
    </div>
  )
}
