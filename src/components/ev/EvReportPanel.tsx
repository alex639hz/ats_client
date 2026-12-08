import { useEffect, useMemo, useState } from 'react'
import { evApi } from '../../ev/client'
import type { EvQuery } from '../../ev/query'
import type { ReportData, SpecConfig } from '../../ev/types'
import { applyFilters, chartFields, FILTER_LABELS, naturalSort, type CornerKey, type FilterKey, type Filters } from '../../ev/reportModel'
import { DocTable, DocumentDetail, Section, SpecView, Summary } from './ReportViews'
import { QuerySummary } from './QuerySummary'
import { buildExportHtml, downloadText, exportFileName } from './exportHtml'

type Tab = 'summary' | 'spec' | 'docs'

interface Props {
  request: EvQuery | null
  onEditQuery: () => void
}

export default function EvReportPanel({ request, onEditQuery }: Props) {
  const [report, setReport] = useState<ReportData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filters, setFilters] = useState<Filters>({})
  const [tab, setTab] = useState<Tab>('summary')
  const [fieldBySpec, setFieldBySpec] = useState<Record<string, string>>({})
  const [heatMode, setHeatMode] = useState<'margin' | 'verdict'>('margin')
  const [corner, setCorner] = useState<CornerKey>('skew')
  const [openDoc, setOpenDoc] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!request) return
    let cancelled = false
    setLoading(true)
    setError(null)
    evApi
      .report(request)
      .then((r) => {
        if (cancelled) return
        setReport(r)
        setFilters({})
        setTab('summary')
        setOpenDoc(null)
      })
      .catch((e: Error) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [request, reloadKey])

  useEffect(() => {
    if (!openDoc) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpenDoc(null)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [openDoc])

  const rows = useMemo(() => (report ? applyFilters(report.rows, filters) : []), [report, filters])

  // Specs that have a valid config and documents in the report.
  const specChoices = useMemo(() => {
    if (!report) return []
    const present = new Set(report.rows.map((r) => r.spec_name ?? ''))
    return report.specs.filter((s) => s.spec && present.has(s.spec_name)).sort((a, b) => naturalSort(a.spec_name, b.spec_name))
  }, [report])

  if (!request)
    return (
      <div>
        <div className="report-header">
          <h1>EV report</h1>
          <p>No query yet. Build one on the Query page, then press "Build report".</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={onEditQuery}>
          Go to Query
        </button>
      </div>
    )

  const setFilter = (key: FilterKey, value: string | undefined) =>
    setFilters((f) => {
      const next = { ...f }
      if (value === undefined || f[key] === value) delete next[key]
      else next[key] = value
      return next
    })

  const onSummaryFilter = (key: FilterKey, value: string) => {
    setFilter(key, value)
    if (key === 'spec_name' && specChoices.some((s) => s.spec_name === value) && filters.spec_name !== value) setTab('spec')
  }

  const activeSpec = specChoices.find((s) => s.spec_name === filters.spec_name) ?? specChoices[0]
  const specRows = activeSpec ? applyFilters(report?.rows ?? [], { ...filters, spec_name: activeSpec.spec_name }) : []
  const { port: _p, lane: _l, ...noCell } = filters
  void _p
  void _l
  const heatRows = activeSpec ? applyFilters(report?.rows ?? [], { ...noCell, spec_name: activeSpec.spec_name }) : []
  const activeField = activeSpec
    ? fieldBySpec[activeSpec.spec_name] ?? chartFields(activeSpec.spec as SpecConfig)[0] ?? ''
    : ''

  const activeFilters = (Object.entries(filters) as [FilterKey, string | undefined][]).filter(
    (e): e is [FilterKey, string] => e[1] !== undefined,
  )

  const docRow = openDoc && report ? report.rows.find((r) => r._id === openDoc) : undefined
  const docSpec = docRow ? report?.specs.find((s) => s.spec_name === docRow.spec_name)?.spec : null

  async function exportHtml() {
    if (!report) return
    setExporting(true)
    try {
      downloadText(exportFileName(report), await buildExportHtml(report))
    } catch (e) {
      setError(`Export failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="ev-report">
      <div className="report-header ev-report-header">
        <div>
          <h1>EV report</h1>
          {report && <QuerySummary report={report} />}
        </div>
        <div className="ev-actions">
          <button type="button" className="btn" onClick={onEditQuery}>
            Edit query
          </button>
          <button type="button" className="btn" onClick={() => setReloadKey((k) => k + 1)} disabled={loading}>
            Rebuild
          </button>
          <button type="button" className="btn btn-primary" onClick={exportHtml} disabled={!report || exporting || loading}>
            {exporting ? 'Exporting…' : 'Export HTML'}
          </button>
        </div>
      </div>

      {loading && <p className="ev-muted">Building the report…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {report && !loading && (
        <>
          <p className="ev-muted ev-report-meta">
            {report.count} documents read · verified with{' '}
            {report.specs.filter((s) => s.spec).map((s) => `${s.spec_name} v${s.version}`).join(', ') || 'no spec files'} · built{' '}
            {report.generated_at.replace('T', ' ').slice(0, 19)} UTC
          </p>

          {report.count === 0 ? (
            <p className="ev-empty">No documents match this query. Widen the dates or remove filters on the Query page.</p>
          ) : (
            <>
              <div className="ev-filterbar" aria-live="polite">
                {activeFilters.length === 0 ? (
                  <span className="ev-muted">Click a row, tile or heatmap cell to filter every view.</span>
                ) : (
                  <>
                    <span className="ev-muted">
                      Showing {rows.length} of {report.count}:
                    </span>
                    {activeFilters.map(([k, v]) => (
                      <button key={k} type="button" className="ev-chip" onClick={() => setFilter(k, undefined)} title="Remove filter">
                        {FILTER_LABELS[k]}: {v || '(none)'} <span aria-hidden="true">×</span>
                      </button>
                    ))}
                    <button type="button" className="ev-link" onClick={() => setFilters({})}>
                      Clear all
                    </button>
                  </>
                )}
              </div>

              <div className="ev-tabs" role="tablist">
                {(
                  [
                    ['summary', 'Summary'],
                    ['spec', 'Spec view'],
                    ['docs', `Documents (${rows.length})`],
                  ] as [Tab, string][]
                ).map(([t, label]) => (
                  <button key={t} type="button" role="tab" aria-selected={tab === t} className={tab === t ? 'active' : ''} onClick={() => setTab(t)}>
                    {label}
                  </button>
                ))}
              </div>

              {tab === 'summary' && <Summary report={report} rows={rows} onFilter={onSummaryFilter} onOpenDoc={setOpenDoc} />}

              {tab === 'spec' &&
                (activeSpec ? (
                  <>
                    <div className="ev-spec-picker" role="group" aria-label="Spec">
                      {specChoices.map((s) => (
                        <button
                          key={s.spec_name}
                          type="button"
                          className={`ev-chip${s.spec_name === activeSpec.spec_name ? ' active' : ''}`}
                          onClick={() => setFilters((f) => ({ ...f, spec_name: s.spec_name, port: undefined, lane: undefined }))}
                        >
                          {s.spec_name}
                        </button>
                      ))}
                    </div>
                    <SpecView
                      info={activeSpec}
                      rows={specRows}
                      heatRows={heatRows}
                      field={activeField}
                      heatMode={heatMode}
                      corner={corner}
                      selectedCell={{ port: filters.port, lane: filters.lane }}
                      onField={(f) => setFieldBySpec((m) => ({ ...m, [activeSpec.spec_name]: f }))}
                      onHeatMode={setHeatMode}
                      onCorner={setCorner}
                      onCell={(port, lane) =>
                        setFilters((f) => {
                          const same = f.port === port && f.lane === lane
                          return { ...f, spec_name: activeSpec.spec_name, port: same ? undefined : port, lane: same ? undefined : lane }
                        })
                      }
                      onOpenDoc={setOpenDoc}
                    />
                  </>
                ) : (
                  <p className="ev-empty">None of the documents has a valid spec file. Add one in specs/ (see the Spec configs page).</p>
                ))}

              {tab === 'docs' && (
                <Section title="All documents">
                  <DocTable rows={rows} onOpenDoc={setOpenDoc} />
                </Section>
              )}
            </>
          )}
        </>
      )}

      {docRow && (
        <div className="ev-drawer-backdrop" onClick={() => setOpenDoc(null)}>
          <aside className="ev-drawer" role="dialog" aria-label="Document details" onClick={(e) => e.stopPropagation()}>
            <div className="ev-drawer-bar">
              <strong>Document</strong>
              <button type="button" className="btn" onClick={() => setOpenDoc(null)}>
                Close
              </button>
            </div>
            <DocumentDetail row={docRow} spec={docSpec} />
          </aside>
        </div>
      )}
    </div>
  )
}
