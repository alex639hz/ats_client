// The static report markup for the HTML export (all views expanded, no handlers).

import type { ReportData, SpecConfig } from '../../ev/types'
import { chartFields, countVerdicts, naturalSort, yieldOf } from '../../ev/reportModel'
import { DocTable, Section, SpecView, Summary } from './ReportViews'
import { QuerySummary } from './QuerySummary'

export default function ExportReport({ report }: { report: ReportData }) {
  const valid = report.specs.filter((s) => s.spec)
  const present = new Set(report.rows.map((r) => r.spec_name ?? ''))
  const specsShown = valid.filter((s) => present.has(s.spec_name)).sort((a, b) => naturalSort(a.spec_name, b.spec_name))
  const unverified = report.rows.filter((r) => r.verification.verdict === 'no_spec')
  const c = countVerdicts(report.rows)
  return (
    <div className="ev-export">
      <header className="ev-export-head">
        <h1>EV report</h1>
        <QuerySummary report={report} />
        <p className="ev-muted">
          {report.count} documents · yield {yieldOf(c) === null ? '–' : `${((yieldOf(c) as number) * 100).toFixed(1)}%`} · generated{' '}
          {report.generated_at.replace('T', ' ').slice(0, 19)} UTC · EV report v{report.version}. Click a table header to sort, a document row for its
          details.
        </p>
        <nav className="ev-export-nav">
          <a href="#summary">Summary</a>
          {specsShown.map((s) => (
            <a key={s.spec_name} href={`#spec-${s.spec_name}`}>
              {s.spec_name}
            </a>
          ))}
          {unverified.length > 0 && <a href="#unverified">Not verified</a>}
          <a href="#trace">Traceability</a>
        </nav>
      </header>

      <div id="summary" className="ev-export-part">
        <Summary report={report} rows={report.rows} />
      </div>

      {specsShown.map((info) => {
        const rows = report.rows.filter((r) => r.spec_name === info.spec_name)
        return (
          <div key={info.spec_name} id={`spec-${info.spec_name}`} className="ev-export-part">
            <SpecView info={info} rows={rows} field={chartFields(info.spec as SpecConfig)[0] ?? ''} heatMode="margin" corner="skew" />
          </div>
        )
      })}

      {unverified.length > 0 && (
        <div id="unverified" className="ev-export-part">
          <Section title="Documents without a valid spec">
            <DocTable rows={unverified} limit={2000} />
          </Section>
        </div>
      )}

      <div id="trace" className="ev-export-part">
        <Section title="Traceability">
          <p className="ev-muted">The query and the spec files (with versions) this report was built from.</p>
          <pre className="ev-json">{report.filter_preview}</pre>
          <ul>
            {report.specs.map((s) => (
              <li key={s.file}>
                specs/{s.file} · v{s.version || '?'} {s.errors.length ? `· ${s.errors.length} problem(s), not used` : ''}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <dialog id="ev-dialog" className="ev-dialog">
        <form method="dialog" className="ev-dialog-bar">
          <strong id="ev-dialog-title">Document</strong>
          <button className="btn">Close</button>
        </form>
        <pre id="ev-dialog-body" className="ev-json" />
      </dialog>
    </div>
  )
}
