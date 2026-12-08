// Presentational report views, shared by the live report page and the HTML export.
// Handlers are optional: without them (export) the views render as static, non-clickable markup.

import { useMemo, useState, type ReactNode } from 'react'
import type { DocVerdict, ReportData, ReportRow, SpecConfig, SpecInfo } from '../../ev/types'
import { fieldStats } from '../../ev/stats'
import { describeCheck, verdictRank } from '../../ev/verify'
import {
  cellSummary,
  chartFields,
  CORNERS,
  countVerdicts,
  fieldLabel,
  fmtTime,
  fmtValue,
  groupBy,
  naturalSort,
  numValue,
  startMs,
  yieldOf,
  type CornerKey,
  type FilterKey,
} from '../../ev/reportModel'
import { Heatmap, Histogram, StripChart, Timeline, TrendChart, VerdictBadge, VerdictBar, VerdictLegend, type HeatCell } from './charts'

export type OnFilter = (key: FilterKey, value: string) => void
export type OnOpenDoc = (id: string) => void

const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(1)}%`)

function docTip(r: ReportRow, field?: string): string {
  const parts = [
    `${r.spec_name ?? ''} · port ${r.port ?? '–'} lane ${r.lane ?? '–'}`,
    `${r.skew ?? ''} ${fmtTime(r.start_time)}`,
  ]
  if (field) {
    const f = r.verification.fields[field]
    parts.push(`${field}: ${fmtValue(r.results?.[field])}${f ? ` (${f.verdict}${f.margin != null ? `, margin ${fmtValue(f.margin)}` : ''})` : ''}`)
  } else parts.push(`verdict: ${r.verification.verdict}`)
  return parts.join('\n')
}

export function Section({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="ev-section">
      <div className="ev-section-head">
        <h2>{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

function GroupTable({
  title,
  rows,
  keyOf,
  filterKey,
  onFilter,
  extra,
}: {
  title: string
  rows: ReportRow[]
  keyOf: (r: ReportRow) => string
  filterKey: FilterKey
  onFilter?: OnFilter
  extra?: (key: string, rows: ReportRow[]) => ReactNode
}) {
  const groups = [...groupBy(rows, keyOf)].sort((a, b) => naturalSort(a[0], b[0]))
  return (
    <div className="ev-table-wrap">
      <table className="ev-table">
        <thead>
          <tr>
            <th>{title}</th>
            {extra && <th>Version</th>}
            <th className="ev-num">Docs</th>
            <th>Verdicts</th>
            <th className="ev-num">Pass</th>
            <th className="ev-num">Warn</th>
            <th className="ev-num">Fail</th>
            <th className="ev-num">Other</th>
            <th className="ev-num">Yield</th>
          </tr>
        </thead>
        <tbody>
          {groups.map(([key, list]) => {
            const c = countVerdicts(list)
            return (
              <tr
                key={key}
                className={onFilter ? 'ev-clickable' : undefined}
                onClick={onFilter ? () => onFilter(filterKey, key) : undefined}
                title={onFilter ? `Show only ${title.toLowerCase()} ${key || '(none)'}` : undefined}
              >
                <td>{key || <em>(none)</em>}</td>
                {extra && <td>{extra(key, list)}</td>}
                <td className="ev-num">{c.total}</td>
                <td>
                  <VerdictBar counts={c} width={110} />
                </td>
                <td className="ev-num">{c.pass}</td>
                <td className="ev-num">{c.warn}</td>
                <td className="ev-num">{c.fail}</td>
                <td className="ev-num">{c.missing + c.invalid + c.no_spec}</td>
                <td className="ev-num">{pct(yieldOf(c))}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function Problems({ report, rows }: { report: ReportData; rows: ReportRow[] }) {
  const noSpec = [...groupBy(rows.filter((r) => r.verification.verdict === 'no_spec'), (r) => r.spec_name ?? '')]
  const unexpected = new Map<string, number>()
  const badFields = new Map<string, number>()
  for (const r of rows) {
    for (const f of r.verification.unexpected_fields) {
      const k = `${r.spec_name} · results.${f}`
      unexpected.set(k, (unexpected.get(k) ?? 0) + 1)
    }
    for (const [name, f] of Object.entries(r.verification.fields)) {
      if (f.verdict === 'missing' || f.verdict === 'invalid') {
        const k = `${r.spec_name} · results.${name} · ${f.verdict}`
        badFields.set(k, (badFields.get(k) ?? 0) + 1)
      }
    }
  }
  const specErrors = report.specs.filter((s) => s.errors.length)
  if (!noSpec.length && !unexpected.size && !badFields.size && !specErrors.length)
    return <p className="ev-ok">No data problems: every document has a valid spec, and every field is present, well-typed and described.</p>
  return (
    <ul className="ev-problems">
      {specErrors.map((s) => (
        <li key={s.file}>
          <VerdictBadge verdict="invalid" compact /> <strong>specs/{s.file}</strong> has {s.errors.length} problem(s), so its documents are not verified:{' '}
          {s.errors.slice(0, 3).join(' ')}
          {s.errors.length > 3 ? ' …' : ''}
        </li>
      ))}
      {noSpec.map(([name, list]) => (
        <li key={name}>
          <VerdictBadge verdict="no_spec" compact /> <strong>{name || '(no spec_name)'}</strong>: {list.length} document(s) not verified.{' '}
          {list[0].verification.message}
        </li>
      ))}
      {[...badFields].map(([k, n]) => (
        <li key={k}>
          <VerdictBadge verdict={k.endsWith('missing') ? 'missing' : 'invalid'} compact /> <code>{k}</code> in {n} document(s). Check the automation
          that writes this field.
        </li>
      ))}
      {[...unexpected].map(([k, n]) => (
        <li key={k}>
          <span className="ev-badge ev-badge-info" aria-hidden="true">+</span> <code>{k}</code> in {n} document(s) is not described in the spec file. Add
          it to the spec, or stop writing it.
        </li>
      ))}
    </ul>
  )
}

export function Summary({
  report,
  rows,
  onFilter,
  onOpenDoc,
}: {
  report: ReportData
  rows: ReportRow[]
  onFilter?: OnFilter
  onOpenDoc?: OnOpenDoc
}) {
  const c = countVerdicts(rows)
  const versions = new Map(report.specs.map((s) => [s.spec_name, s]))
  const lanes = [...groupBy(rows, (r) => r.spec_name ?? '')]
    .sort((a, b) => naturalSort(a[0], b[0]))
    .map(([label, list]) => ({
      label: label || '(none)',
      points: list
        .map((r) => ({ id: r._id, t: startMs(r) ?? NaN, verdict: r.verification.verdict, tip: docTip(r) }))
        .filter((p) => Number.isFinite(p.t)),
    }))
  const tiles: [string, string, DocVerdict | null][] = [
    ['Documents', String(c.total), null],
    ['Yield (verified)', pct(yieldOf(c)), null],
    ['Pass', String(c.pass), 'pass'],
    ['Warn', String(c.warn), 'warn'],
    ['Fail', String(c.fail), 'fail'],
    ['Missing / invalid', String(c.missing + c.invalid), 'missing'],
    ['No spec', String(c.no_spec), 'no_spec'],
  ]
  return (
    <>
      <div className="ev-tiles">
        {tiles.map(([label, value, v]) => (
          <div
            key={label}
            className={`ev-tile${v && onFilter && v !== 'missing' ? ' ev-clickable' : ''}`}
            onClick={v && onFilter && v !== 'missing' ? () => onFilter('verdict', v) : undefined}
          >
            <div className="ev-tile-label">
              {v && <VerdictBadge verdict={v} compact />} {label}
            </div>
            <div className="ev-tile-value">{value}</div>
          </div>
        ))}
      </div>

      <Section title="By spec">
        <GroupTable
          title="Spec"
          rows={rows}
          keyOf={(r) => r.spec_name ?? ''}
          filterKey="spec_name"
          onFilter={onFilter}
          extra={(key) => versions.get(key)?.version || '–'}
        />
      </Section>

      <div className="ev-grid-2 ev-grid-wide">
        <Section title="By operator">
          <GroupTable title="Operator" rows={rows} keyOf={(r) => String(r.operator ?? '')} filterKey="operator" onFilter={onFilter} />
        </Section>
        <Section title="By session">
          <GroupTable title="Session" rows={rows} keyOf={(r) => String(r.session_id ?? '')} filterKey="session_id" onFilter={onFilter} />
        </Section>
      </div>

      <Section title="Test timeline" actions={<VerdictLegend />}>
        <Timeline lanes={lanes} onPoint={onOpenDoc} />
      </Section>

      <Section title="Data problems">
        <Problems report={report} rows={rows} />
      </Section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Spec view
// ---------------------------------------------------------------------------

export function FieldStatsTable({
  spec,
  rows,
  selected,
  onSelect,
}: {
  spec: SpecConfig
  rows: ReportRow[]
  selected?: string
  onSelect?: (field: string) => void
}) {
  return (
    <div className="ev-table-wrap">
      <table className="ev-table">
        <thead>
          <tr>
            <th>Field</th>
            <th>Limit</th>
            <th className="ev-num">n</th>
            <th className="ev-num">Mean</th>
            <th className="ev-num">Std</th>
            <th className="ev-num">Min</th>
            <th className="ev-num">Max</th>
            <th className="ev-num">Cp</th>
            <th className="ev-num">Cpk</th>
            <th>Verdicts</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(spec.fields).map(([name, f]) => {
            const numeric = f.type === 'number' || f.type === 'int'
            const s = numeric ? fieldStats(rows.map((r) => numValue(r, name)).filter((v): v is number => v !== null), f.check) : null
            const verdicts = rows.map((r) => r.verification.fields[name]?.verdict).filter((v) => v !== undefined) as DocVerdict[]
            const counts = countVerdicts([])
            verdicts.forEach((v) => {
              counts[v]++
              counts.total++
            })
            const clickable = numeric && onSelect
            return (
              <tr
                key={name}
                className={`${clickable ? 'ev-clickable' : ''}${selected === name ? ' ev-row-selected' : ''}`}
                onClick={clickable ? () => onSelect(name) : undefined}
              >
                <td>
                  <code>{name}</code>
                  {f.required && <span className="ev-req" title="Required">*</span>}
                </td>
                <td>{describeCheck(f.check, f.unit) || '–'}</td>
                <td className="ev-num">{s?.n ?? verdicts.length}</td>
                <td className="ev-num">{s ? fmtValue(s.mean) : ''}</td>
                <td className="ev-num">{s ? fmtValue(s.std) : ''}</td>
                <td className="ev-num">{s ? fmtValue(s.min) : ''}</td>
                <td className="ev-num">{s ? fmtValue(s.max) : ''}</td>
                <td className="ev-num">{s?.cp != null ? s.cp.toFixed(2) : ''}</td>
                <td className={`ev-num${s?.cpk != null && s.cpk < 1.33 ? ' ev-cpk-low' : ''}`}>{s?.cpk != null ? s.cpk.toFixed(2) : ''}</td>
                <td>{counts.total > 0 && <VerdictBar counts={counts} width={120} />}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

export function SpecView({
  info,
  rows,
  heatRows,
  field,
  heatMode,
  corner,
  selectedCell,
  onField,
  onHeatMode,
  onCorner,
  onCell,
  onOpenDoc,
}: {
  info: SpecInfo
  rows: ReportRow[]
  // Rows for the heatmap: the same filters minus port / lane, so the selected cell stays in context.
  heatRows?: ReportRow[]
  field: string
  heatMode: 'margin' | 'verdict'
  corner: CornerKey
  selectedCell?: { port?: string; lane?: string }
  onField?: (f: string) => void
  onHeatMode?: (m: 'margin' | 'verdict') => void
  onCorner?: (c: CornerKey) => void
  onCell?: (port: string, lane: string) => void
  onOpenDoc?: OnOpenDoc
}) {
  const spec = info.spec as SpecConfig
  const fields = chartFields(spec)
  const f = spec.fields[field]
  const log = f?.display?.scale === 'log'
  const label = fieldLabel(spec, field)
  const c = countVerdicts(rows)
  const overridden = rows.filter((r) => r.verification.override !== undefined).length

  const heat = useMemo(() => {
    const src = heatRows ?? rows
    const ports = [...new Set(src.map((r) => String(r.port ?? '')))].filter((x) => x !== '').sort(naturalSort)
    const lanes = [...new Set(src.map((r) => String(r.lane ?? '')))].filter((x) => x !== '').sort(naturalSort)
    const cells: HeatCell[] = []
    for (const [k, list] of groupBy(src, (r) => `${r.port ?? ''}|${r.lane ?? ''}`)) {
      const [row, col] = k.split('|')
      cells.push({ row, col, ...cellSummary(list, field) })
    }
    return { ports, lanes, cells }
  }, [rows, heatRows, field])

  const points = rows
    .map((r) => {
      const v = numValue(r, field)
      const fr = r.verification.fields[field]
      return v === null || !fr ? null : { id: r._id, v, verdict: fr.verdict as DocVerdict, tip: docTip(r, field), row: r }
    })
    .filter((p): p is NonNullable<typeof p> => p !== null)
  const groups = [...groupBy(points, (p) => CORNERS[corner].get(p.row))].sort((a, b) => naturalSort(a[0], b[0])).map(([g, pts]) => ({ label: g, points: pts }))
  const trend = points.map((p) => ({ ...p, t: startMs(p.row) ?? NaN })).filter((p) => Number.isFinite(p.t))

  return (
    <>
      <div className="ev-spec-head">
        <div>
          <h2>
            {spec.spec_name} <span className="ev-muted">v{spec.version}</span>
          </h2>
          {spec.description && <p className="ev-muted">{spec.description}</p>}
          <p className="ev-muted">
            {c.total} document(s) · yield {pct(yieldOf(c))}
            {overridden > 0 && ` · ${overridden} judged with an override rule`}
          </p>
        </div>
        <VerdictBar counts={c} width={220} />
      </div>

      <Section title="Fields">
        <FieldStatsTable spec={spec} rows={rows} selected={field} onSelect={onField} />
      </Section>

      {fields.length === 0 ? (
        <p className="ev-empty">This spec has no numeric fields to chart.</p>
      ) : (
        <>
          <div className="ev-toolbar">
            <label className="ev-control">
              Field
              <select className="select" value={field} onChange={(e) => onField?.(e.target.value)} disabled={!onField}>
                {fields.map((n) => (
                  <option key={n} value={n}>
                    {fieldLabel(spec, n)}
                  </option>
                ))}
              </select>
            </label>
            <span className="ev-muted">Limit: {describeCheck(f?.check, f?.unit) || 'none'}</span>
          </div>

          <div className="ev-grid-2">
            <Section
              title="Port × lane"
              actions={
                onHeatMode && (
                  <div className="ev-seg" role="group" aria-label="Heatmap colour">
                    {(['margin', 'verdict'] as const).map((m) => (
                      <button key={m} type="button" className={heatMode === m ? 'active' : ''} onClick={() => onHeatMode(m)}>
                        {m === 'margin' ? 'Margin' : 'Verdict'}
                      </button>
                    ))}
                  </div>
                )
              }
            >
              {heat.ports.length && heat.lanes.length ? (
                <Heatmap
                  cells={heat.cells}
                  rows={heat.ports}
                  cols={heat.lanes}
                  rowLabel="Port"
                  colLabel="Lane"
                  mode={heatMode}
                  unit={f?.unit}
                  selected={selectedCell ? { row: selectedCell.port, col: selectedCell.lane } : undefined}
                  onCell={onCell}
                />
              ) : (
                <p className="ev-empty">The documents have no port / lane values.</p>
              )}
            </Section>
            <Section title={`Distribution of ${label}`}>
              <Histogram values={points.map((p) => p.v)} check={f?.check} log={log} label={label} />
            </Section>
          </div>

          <div className="ev-grid-2">
            <Section
              title={`${label} by ${CORNERS[corner].label.toLowerCase()}`}
              actions={
                onCorner && (
                  <select className="select ev-select-sm" value={corner} onChange={(e) => onCorner(e.target.value as CornerKey)} aria-label="Compare by">
                    {(Object.keys(CORNERS) as CornerKey[]).map((k) => (
                      <option key={k} value={k}>
                        by {CORNERS[k].label}
                      </option>
                    ))}
                  </select>
                )
              }
            >
              <StripChart groups={groups} check={f?.check} log={log} label={label} onPoint={onOpenDoc} />
              <VerdictLegend verdicts={['pass', 'warn', 'fail']} />
            </Section>
            <Section title={`${label} over time`}>
              <TrendChart points={trend} check={f?.check} log={log} label={label} onPoint={onOpenDoc} />
            </Section>
          </div>
        </>
      )}

      <Section title="Documents">
        <DocTable rows={rows} spec={spec} onOpenDoc={onOpenDoc} />
      </Section>
    </>
  )
}

// ---------------------------------------------------------------------------
// Document table (sortable)
// ---------------------------------------------------------------------------

interface Col {
  key: string
  label: string
  num?: boolean
  sortValue: (r: ReportRow) => string | number
  render: (r: ReportRow) => ReactNode
}

function commonCols(): Col[] {
  return [
    { key: 'start_time', label: 'Start (UTC)', sortValue: (r) => startMs(r) ?? 0, render: (r) => fmtTime(r.start_time) },
    { key: 'verdict', label: 'Verdict', sortValue: (r) => verdictRank(r.verification.verdict), render: (r) => <VerdictBadge verdict={r.verification.verdict} /> },
    { key: 'port', label: 'Port', num: true, sortValue: (r) => Number(r.port ?? -1), render: (r) => String(r.port ?? '') },
    { key: 'lane', label: 'Lane', num: true, sortValue: (r) => Number(r.lane ?? -1), render: (r) => String(r.lane ?? '') },
    { key: 'skew', label: 'Skew', sortValue: (r) => String(r.skew ?? ''), render: (r) => String(r.skew ?? '') },
    { key: 'operator', label: 'Operator', sortValue: (r) => String(r.operator ?? ''), render: (r) => String(r.operator ?? '') },
  ]
}

export function DocTable({
  rows,
  spec,
  onOpenDoc,
  limit = 500,
}: {
  rows: ReportRow[]
  spec?: SpecConfig
  onOpenDoc?: OnOpenDoc
  limit?: number
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: 'verdict', dir: -1 })
  const [showAll, setShowAll] = useState(false)
  const cols: Col[] = useMemo(() => {
    const base = commonCols()
    if (!spec)
      return [
        ...base.slice(0, 2),
        { key: 'spec_name', label: 'Spec', sortValue: (r) => String(r.spec_name ?? ''), render: (r) => String(r.spec_name ?? '') },
        { key: 'test_name', label: 'Test', sortValue: (r) => String(r.test_name ?? ''), render: (r) => String(r.test_name ?? '') },
        ...base.slice(2),
        { key: 'session_id', label: 'Session', sortValue: (r) => String(r.session_id ?? ''), render: (r) => String(r.session_id ?? '') },
      ]
    return [
      ...base,
      ...Object.keys(spec.fields).map(
        (name): Col => ({
          key: `results.${name}`,
          label: name,
          num: spec.fields[name].type === 'number' || spec.fields[name].type === 'int',
          sortValue: (r) => {
            const v = r.results?.[name]
            return typeof v === 'number' ? v : String(v ?? '')
          },
          render: (r) => {
            const fr = r.verification.fields[name]
            const text = fmtValue(r.results?.[name])
            if (!fr) return text
            return (
              <span className={`ev-val ev-val-${fr.verdict}`} title={[fr.limit && `limit ${fr.limit}`, fr.message].filter(Boolean).join('\n')}>
                {fr.verdict !== 'pass' && <span aria-hidden="true">{VERDICT_ICON[fr.verdict]} </span>}
                {fr.verdict === 'missing' ? 'missing' : text}
              </span>
            )
          },
        }),
      ),
    ]
  }, [spec])

  const sorted = useMemo(() => {
    const col = cols.find((c) => c.key === sort.key) ?? cols[0]
    return [...rows].sort((a, b) => {
      const x = col.sortValue(a)
      const y = col.sortValue(b)
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'en', { numeric: true })
      return d * sort.dir || (startMs(a) ?? 0) - (startMs(b) ?? 0)
    })
  }, [rows, cols, sort])

  const shown = showAll ? sorted : sorted.slice(0, limit)
  return (
    <>
      <div className="ev-table-wrap ev-table-scroll">
        <table className="ev-table ev-doc-table">
          <thead>
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className={`ev-sortable${c.num ? ' ev-num' : ''}`}
                  aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                  onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : 1 }))}
                >
                  {c.label}
                  {sort.key === c.key ? (sort.dir === 1 ? ' ▲' : ' ▼') : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r._id} data-id={r._id} className={onOpenDoc ? 'ev-clickable' : undefined} onClick={onOpenDoc ? () => onOpenDoc(r._id) : undefined}>
                {cols.map((c) => (
                  <td key={c.key} className={c.num ? 'ev-num' : undefined} data-v={String(c.sortValue(r))}>
                    {c.render(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sorted.length > limit && (
        <p className="ev-muted ev-table-note">
          {showAll ? `All ${sorted.length} documents shown.` : `Showing ${limit} of ${sorted.length} documents (sorted by ${sort.key}).`}{' '}
          <button type="button" className="ev-link" onClick={() => setShowAll((s) => !s)}>
            {showAll ? 'Show fewer' : 'Show all'}
          </button>
        </p>
      )}
    </>
  )
}

const VERDICT_ICON: Record<DocVerdict, string> = { pass: '✓', warn: '!', fail: '✕', missing: '?', invalid: '≠', no_spec: '∅' }

// ---------------------------------------------------------------------------
// Document detail
// ---------------------------------------------------------------------------

export function DocumentDetail({ row, spec }: { row: ReportRow; spec?: SpecConfig | null }) {
  const v = row.verification
  const { results, verification, ...common } = row
  void verification
  const resultNames = [...new Set([...Object.keys(spec?.fields ?? {}), ...Object.keys(results ?? {})])]
  return (
    <div className="ev-doc">
      <div className="ev-doc-head">
        <VerdictBadge verdict={v.verdict} />
        <span>
          <strong>{row.spec_name}</strong> · {row.test_name} · port {String(row.port ?? '–')} lane {String(row.lane ?? '–')}
        </span>
      </div>
      <p className="ev-muted">
        {fmtTime(row.start_time)} UTC · {row.operator} · session {row.session_id ?? '–'}
        {v.spec_version && ` · spec v${v.spec_version}`}
        {v.override !== undefined && ` · override rule ${v.override + 1} applied`}
      </p>
      {v.message && <p className="ev-note">{v.message}</p>}

      <h3>Results</h3>
      <div className="ev-table-wrap">
        <table className="ev-table">
          <thead>
            <tr>
              <th>Field</th>
              <th>Value</th>
              <th>Limit</th>
              <th>Verdict</th>
              <th className="ev-num">Margin</th>
              <th>Note</th>
            </tr>
          </thead>
          <tbody>
            {resultNames.map((name) => {
              const fr = v.fields[name]
              const unit = spec?.fields[name]?.unit
              const unexpected = v.unexpected_fields.includes(name)
              return (
                <tr key={name}>
                  <td>
                    <code>{name}</code>
                  </td>
                  <td>
                    {fmtValue(results?.[name])}
                    {unit && typeof results?.[name] === 'number' ? ` ${unit}` : ''}
                  </td>
                  <td>{fr?.limit ?? ''}</td>
                  <td>{fr ? <VerdictBadge verdict={fr.verdict} /> : unexpected ? <span className="ev-muted">not in spec</span> : <span className="ev-muted">not tested</span>}</td>
                  <td className="ev-num">{fr?.margin != null ? `${fmtValue(fr.margin)}${unit ? ' ' + unit : ''}` : ''}</td>
                  <td>{fr?.message ?? ''}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <h3>Raw document</h3>
      <pre className="ev-json">{JSON.stringify({ ...common, results }, null, 2)}</pre>
    </div>
  )
}
