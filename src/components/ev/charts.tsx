// SVG charts for the EV report. No chart library: they render the same in the app and in the
// self-contained HTML export. Hover tooltips use SVG <title>, so they work in both.

import type { Check, DocVerdict } from '../../ev/types'
import { specLimits } from '../../ev/stats'
import { fmtValue, type VerdictCounts } from '../../ev/reportModel'
import { VERDICTS } from '../../ev/verify'

// ---------------------------------------------------------------------------
// Verdict tokens: color + icon + label, so a verdict is never shown by color alone.
// ---------------------------------------------------------------------------

const VERDICT_META: Record<DocVerdict, { label: string; icon: string; color: string }> = {
  pass: { label: 'Pass', icon: '✓', color: 'var(--v-pass)' },
  warn: { label: 'Warn', icon: '!', color: 'var(--v-warn)' },
  fail: { label: 'Fail', icon: '✕', color: 'var(--v-fail)' },
  missing: { label: 'Missing', icon: '?', color: 'var(--v-missing)' },
  invalid: { label: 'Invalid', icon: '≠', color: 'var(--v-invalid)' },
  no_spec: { label: 'No spec', icon: '∅', color: 'var(--v-nospec)' },
}

export function VerdictBadge({ verdict, compact }: { verdict: DocVerdict; compact?: boolean }) {
  const m = VERDICT_META[verdict]
  return (
    <span className={`ev-badge ev-badge-${verdict}`} title={m.label}>
      <span aria-hidden="true">{m.icon}</span>
      {compact ? <span className="ev-sr">{m.label}</span> : ` ${m.label}`}
    </span>
  )
}

export function VerdictLegend({ verdicts = VERDICTS }: { verdicts?: DocVerdict[] }) {
  return (
    <div className="ev-legend">
      {verdicts.map((v) => (
        <span key={v} className="ev-legend-item">
          <span className="ev-swatch" style={{ background: VERDICT_META[v].color }} aria-hidden="true" />
          {VERDICT_META[v].icon} {VERDICT_META[v].label}
        </span>
      ))}
    </div>
  )
}

// Horizontal stacked bar of verdict counts; 2px surface gaps between segments.
export function VerdictBar({ counts, width = 160 }: { counts: VerdictCounts; width?: number }) {
  const h = 12
  const parts = VERDICTS.filter((v) => counts[v] > 0)
  const gap = 2
  const usable = width - gap * Math.max(parts.length - 1, 0)
  const widths = parts.map((v) => Math.max((counts[v] / counts.total) * usable, 1.5))
  const starts = widths.map((_, i) => widths.slice(0, i).reduce((s, w) => s + w + gap, 0))
  const title = parts.map((v) => `${VERDICT_META[v].label} ${counts[v]}`).join(', ')
  return (
    <svg className="ev-vbar" width={width} height={h} role="img" aria-label={title}>
      <title>{title}</title>
      {counts.total === 0 && <rect width={width} height={h} rx={3} fill="var(--border)" />}
      {parts.map((v, i) => (
        <rect
          key={v}
          x={starts[i]}
          width={widths[i]}
          height={h}
          rx={i === 0 || i === parts.length - 1 ? 3 : 0}
          fill={VERDICT_META[v].color}
        />
      ))}
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Scales and axes
// ---------------------------------------------------------------------------

function niceTicks(min: number, max: number, count = 5): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return []
  if (min === max) {
    const d = Math.abs(min) * 0.1 || 1
    min -= d
    max += d
  }
  const raw = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const out: number[] = []
  for (let t = Math.ceil(min / step) * step; t <= max + step * 1e-9; t += step) out.push(Number(t.toPrecision(12)))
  return out
}

function linear(d0: number, d1: number, r0: number, r1: number) {
  const span = d1 - d0 || 1
  return (v: number) => r0 + ((v - d0) / span) * (r1 - r0)
}

function extent(values: number[], extra: (number | null)[] = []): [number, number] {
  const all = [...values, ...extra.filter((x): x is number => x !== null && Number.isFinite(x))]
  if (all.length === 0) return [0, 1]
  let lo = Math.min(...all)
  let hi = Math.max(...all)
  if (lo === hi) {
    const d = Math.abs(lo) * 0.05 || 1
    lo -= d
    hi += d
  }
  const pad = (hi - lo) * 0.06
  return [lo - pad, hi + pad]
}

const tickLabel = (v: number, log: boolean) => (log ? `1e${Math.round(v)}` : fmtValue(v))

interface LimitLines {
  lsl: number | null
  usl: number | null
  warnLo: number | null
  warnHi: number | null
}

function limitLines(check: Check | undefined, log: boolean): LimitLines {
  const { lsl, usl } = specLimits(check)
  const t = (v: number | null | undefined) => (v === null || v === undefined ? null : log ? (v > 0 ? Math.log10(v) : null) : v)
  return { lsl: t(lsl), usl: t(usl), warnLo: t(check?.warn_min), warnHi: t(check?.warn_max) }
}

const M = { top: 14, right: 16, bottom: 34, left: 56 }

function YAxis({ ticks, y, x0, x1, log }: { ticks: number[]; y: (v: number) => number; x0: number; x1: number; log: boolean }) {
  return (
    <g className="ev-axis">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={x0} x2={x1} y1={y(t)} y2={y(t)} className="ev-grid" />
          <text x={x0 - 6} y={y(t)} dy="0.32em" textAnchor="end">
            {tickLabel(t, log)}
          </text>
        </g>
      ))}
    </g>
  )
}

// Horizontal limit lines for value-on-y charts.
function HLimits({ lim, y, x0, x1 }: { lim: LimitLines; y: (v: number) => number; x0: number; x1: number }) {
  const line = (v: number | null, cls: string, label: string) =>
    v === null ? null : (
      <g key={label} className={cls}>
        <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} />
        <text x={x1 - 2} y={y(v) - 4} textAnchor="end">
          {label}
        </text>
      </g>
    )
  return (
    <g>
      {line(lim.lsl, 'ev-limit', 'LSL')}
      {line(lim.usl, 'ev-limit', 'USL')}
      {line(lim.warnLo, 'ev-limit ev-limit-warn', 'warn')}
      {line(lim.warnHi, 'ev-limit ev-limit-warn', 'warn')}
    </g>
  )
}

// ---------------------------------------------------------------------------
// Histogram with limit lines
// ---------------------------------------------------------------------------

export function Histogram({ values, check, log, label }: { values: number[]; check?: Check; log?: boolean; label: string }) {
  const W = 520
  const H = 220
  const v = log ? values.filter((x) => x > 0).map(Math.log10) : values
  const lim = limitLines(check, !!log)
  if (v.length === 0) return <p className="ev-empty">No numeric values for {label}.</p>
  const [lo, hi] = extent(v, [lim.lsl, lim.usl])
  const bins = Math.min(30, Math.max(8, Math.ceil(Math.sqrt(v.length))))
  const bw = (hi - lo) / bins
  const counts = new Array<number>(bins).fill(0)
  v.forEach((x) => counts[Math.min(bins - 1, Math.max(0, Math.floor((x - lo) / bw)))]++)
  const maxC = Math.max(...counts)
  const x = linear(lo, hi, M.left, W - M.right)
  const y = linear(0, maxC, H - M.bottom, M.top)
  const yTicks = niceTicks(0, maxC, 4).filter((t) => Number.isInteger(t))
  const xTicks = log ? niceTicks(lo, hi, 5).filter((t) => Number.isInteger(t)) : niceTicks(lo, hi, 6)
  const vline = (val: number | null, cls: string, text: string) =>
    val === null ? null : (
      <g className={cls} key={text}>
        <line x1={x(val)} x2={x(val)} y1={M.top} y2={H - M.bottom} />
        <text x={x(val) + 3} y={M.top + 9}>
          {text}
        </text>
      </g>
    )
  return (
    <svg className="ev-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Histogram of ${label}`}>
      <YAxis ticks={yTicks} y={y} x0={M.left} x1={W - M.right} log={false} />
      {counts.map((c, i) => {
        if (c === 0) return null
        const x0 = x(lo + i * bw) + 1
        const x1 = x(lo + (i + 1) * bw) - 1
        const from = lo + i * bw
        return (
          <rect key={i} className="ev-mark" x={x0} width={Math.max(x1 - x0, 1)} y={y(c)} height={y(0) - y(c)} rx={2} fill="var(--series-1)">
            <title>{`${tickLabel(from, false)} … ${tickLabel(from + bw, false)}${log ? ' (log10)' : ''}: ${c}`}</title>
          </rect>
        )
      })}
      {vline(lim.lsl, 'ev-limit', 'LSL')}
      {vline(lim.usl, 'ev-limit', 'USL')}
      {vline(lim.warnLo, 'ev-limit ev-limit-warn', 'warn')}
      {vline(lim.warnHi, 'ev-limit ev-limit-warn', 'warn')}
      <g className="ev-axis">
        <line x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} className="ev-baseline" />
        {xTicks.map((t) => (
          <text key={t} x={x(t)} y={H - M.bottom + 16} textAnchor="middle">
            {tickLabel(t, !!log)}
          </text>
        ))}
        <text x={(M.left + W - M.right) / 2} y={H - 4} textAnchor="middle" className="ev-axis-title">
          {label}
        </text>
      </g>
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Strip chart: value per corner group (dots + mean tick), shared y axis
// ---------------------------------------------------------------------------

export interface Point {
  id: string
  v: number
  verdict: DocVerdict
  tip: string
}

export function StripChart({
  groups,
  check,
  log,
  label,
  onPoint,
}: {
  groups: { label: string; points: Point[] }[]
  check?: Check
  log?: boolean
  label: string
  onPoint?: (id: string) => void
}) {
  const W = 520
  const H = 240
  const tv = (v: number) => (log ? Math.log10(v) : v)
  const all = groups.flatMap((g) => g.points.filter((p) => !log || p.v > 0).map((p) => tv(p.v)))
  if (all.length === 0) return <p className="ev-empty">No numeric values for {label}.</p>
  const lim = limitLines(check, !!log)
  const [lo, hi] = extent(all, [lim.lsl, lim.usl])
  const y = linear(lo, hi, H - M.bottom, M.top)
  const bandW = (W - M.left - M.right) / Math.max(groups.length, 1)
  const ticks = log ? niceTicks(lo, hi, 5).filter((t) => Number.isInteger(t)) : niceTicks(lo, hi, 5)
  return (
    <svg className="ev-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} by corner`}>
      <YAxis ticks={ticks} y={y} x0={M.left} x1={W - M.right} log={!!log} />
      <HLimits lim={lim} y={y} x0={M.left} x1={W - M.right} />
      {groups.map((g, gi) => {
        const cx = M.left + bandW * (gi + 0.5)
        const pts = g.points.filter((p) => !log || p.v > 0)
        const mean = pts.length ? pts.reduce((s, p) => s + tv(p.v), 0) / pts.length : null
        return (
          <g key={g.label}>
            {pts.map((p, i) => {
              // Deterministic jitter so dots don't sit on top of each other.
              const jitter = ((((i * 2654435761) >>> 0) % 1000) / 1000 - 0.5) * Math.min(bandW * 0.5, 60)
              return (
                <circle
                  key={p.id}
                  className="ev-mark ev-dot"
                  cx={cx + jitter}
                  cy={y(tv(p.v))}
                  r={4}
                  fill={VERDICT_META[p.verdict].color}
                  onClick={onPoint ? () => onPoint(p.id) : undefined}
                >
                  <title>{p.tip}</title>
                </circle>
              )
            })}
            {mean !== null && (
              <line className="ev-mean" x1={cx - Math.min(bandW * 0.35, 44)} x2={cx + Math.min(bandW * 0.35, 44)} y1={y(mean)} y2={y(mean)}>
                <title>{`${g.label}: mean ${fmtValue(log ? 10 ** mean : mean)}, n = ${pts.length}`}</title>
              </line>
            )}
            <text className="ev-axis" x={cx} y={H - M.bottom + 16} textAnchor="middle">
              {g.label || '(none)'}
            </text>
            <text className="ev-axis ev-axis-n" x={cx} y={H - M.bottom + 28} textAnchor="middle">
              n = {pts.length}
            </text>
          </g>
        )
      })}
      <line x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} className="ev-baseline" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Trend: value over start_time
// ---------------------------------------------------------------------------

export function TrendChart({
  points,
  check,
  log,
  label,
  onPoint,
}: {
  points: (Point & { t: number })[]
  check?: Check
  log?: boolean
  label: string
  onPoint?: (id: string) => void
}) {
  const W = 520
  const H = 220
  const pts = points.filter((p) => !log || p.v > 0)
  if (pts.length === 0) return <p className="ev-empty">No timed values for {label}.</p>
  const tv = (v: number) => (log ? Math.log10(v) : v)
  const lim = limitLines(check, !!log)
  const [lo, hi] = extent(pts.map((p) => tv(p.v)), [lim.lsl, lim.usl])
  const t0 = Math.min(...pts.map((p) => p.t))
  const t1 = Math.max(...pts.map((p) => p.t))
  const x = linear(t0, t1 === t0 ? t0 + 1 : t1, M.left + 6, W - M.right - 6)
  const y = linear(lo, hi, H - M.bottom, M.top)
  const ticks = log ? niceTicks(lo, hi, 5).filter((t) => Number.isInteger(t)) : niceTicks(lo, hi, 5)
  const tTicks = t1 === t0 ? [t0] : [t0, t0 + (t1 - t0) / 2, t1]
  const dateLabel = (t: number) => new Date(t).toISOString().slice(5, 16).replace('T', ' ')
  return (
    <svg className="ev-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label} over time`}>
      <YAxis ticks={ticks} y={y} x0={M.left} x1={W - M.right} log={!!log} />
      <HLimits lim={lim} y={y} x0={M.left} x1={W - M.right} />
      {pts.map((p) => (
        <circle
          key={p.id}
          className="ev-mark ev-dot"
          cx={x(p.t)}
          cy={y(tv(p.v))}
          r={4}
          fill={VERDICT_META[p.verdict].color}
          onClick={onPoint ? () => onPoint(p.id) : undefined}
        >
          <title>{p.tip}</title>
        </circle>
      ))}
      <g className="ev-axis">
        <line x1={M.left} x2={W - M.right} y1={H - M.bottom} y2={H - M.bottom} className="ev-baseline" />
        {tTicks.map((t, i) => (
          <text key={i} x={x(t)} y={H - M.bottom + 16} textAnchor={i === 0 ? 'start' : i === tTicks.length - 1 ? 'end' : 'middle'}>
            {dateLabel(t)} UTC
          </text>
        ))}
      </g>
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Heatmap: rows x columns (port x lane) of worst verdict or smallest margin
// ---------------------------------------------------------------------------

export interface HeatCell {
  row: string
  col: string
  verdict: DocVerdict | null
  margin: number | null
  n: number
}

// Diverging blue (margin) <-> red (violation), gray midpoint at zero margin.
function marginColor(m: number, maxAbs: number): string {
  const t = Math.min(Math.abs(m) / (maxAbs || 1), 1)
  const mid = [239, 239, 239]
  const pole = m >= 0 ? [27, 100, 190] : [220, 60, 61]
  const c = mid.map((a, i) => Math.round(a + (pole[i] - a) * t))
  return `rgb(${c[0]},${c[1]},${c[2]})`
}

function marginInk(m: number, maxAbs: number): string {
  return Math.abs(m) / (maxAbs || 1) > 0.55 ? '#ffffff' : 'var(--text)'
}

export function Heatmap({
  cells,
  rows,
  cols,
  rowLabel,
  colLabel,
  mode,
  unit,
  selected,
  onCell,
}: {
  cells: HeatCell[]
  rows: string[]
  cols: string[]
  rowLabel: string
  colLabel: string
  mode: 'margin' | 'verdict'
  unit?: string
  selected?: { row?: string; col?: string }
  onCell?: (row: string, col: string) => void
}) {
  const cell = 34
  const gap = 2
  const left = 64
  const top = 30
  const W = left + cols.length * (cell + gap) + 8
  const H = top + rows.length * (cell + gap) + 8
  const byKey = new Map(cells.map((c) => [`${c.row}|${c.col}`, c]))
  const maxAbs = Math.max(0, ...cells.map((c) => (c.margin === null ? 0 : Math.abs(c.margin))))
  return (
    <div className="ev-heatmap-wrap">
      <svg className="ev-heatmap" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${rowLabel} by ${colLabel} heatmap`}>
        <text className="ev-axis ev-axis-title" x={left} y={10}>
          {colLabel} →
        </text>
        {cols.map((c, ci) => (
          <text key={c} className="ev-axis" x={left + ci * (cell + gap) + cell / 2} y={top - 6} textAnchor="middle">
            {c}
          </text>
        ))}
        {rows.map((r, ri) => (
          <g key={r}>
            <text className="ev-axis" x={left - 8} y={top + ri * (cell + gap) + cell / 2} dy="0.32em" textAnchor="end">
              {rowLabel} {r}
            </text>
            {cols.map((c, ci) => {
              const d = byKey.get(`${r}|${c}`)
              const x = left + ci * (cell + gap)
              const y = top + ri * (cell + gap)
              const isSel = selected?.row === r && selected?.col === c
              if (!d || d.n === 0)
                return <rect key={c} x={x} y={y} width={cell} height={cell} rx={4} className="ev-cell-empty"><title>{`${rowLabel} ${r}, ${colLabel} ${c}: no results`}</title></rect>
              const fill =
                mode === 'margin' && d.margin !== null ? marginColor(d.margin, maxAbs) : d.verdict ? VERDICT_META[d.verdict].color : 'var(--border)'
              const ink = mode === 'margin' && d.margin !== null ? marginInk(d.margin, maxAbs) : 'var(--text)'
              const text = mode === 'margin' ? (d.margin === null ? '–' : fmtValue(Number(d.margin.toPrecision(2)))) : d.verdict ? VERDICT_META[d.verdict].icon : ''
              const tip = `${rowLabel} ${r}, ${colLabel} ${c}\nworst: ${d.verdict ? VERDICT_META[d.verdict].label : '–'}\nmin margin: ${d.margin === null ? '–' : `${fmtValue(d.margin)}${unit ? ' ' + unit : ''}`}\nresults: ${d.n}`
              return (
                <g key={c} className={`ev-cell${onCell ? ' ev-clickable' : ''}`} onClick={onCell ? () => onCell(r, c) : undefined}>
                  <rect x={x} y={y} width={cell} height={cell} rx={4} fill={fill} className={isSel ? 'ev-cell-selected' : undefined} />
                  <text x={x + cell / 2} y={y + cell / 2} dy="0.32em" textAnchor="middle" style={{ fill: ink }} className="ev-cell-text">
                    {text}
                  </text>
                  <title>{tip}</title>
                </g>
              )
            })}
          </g>
        ))}
      </svg>
      {mode === 'margin' && (
        <div className="ev-legend">
          <span className="ev-legend-item">
            <span className="ev-ramp" aria-hidden="true" />
            min margin{unit ? ` (${unit})` : ''}: red = outside the limit, gray = at the limit, blue = inside
          </span>
        </div>
      )}
      {mode === 'verdict' && <VerdictLegend verdicts={['pass', 'warn', 'fail', 'missing', 'invalid']} />}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Timeline: one lane per spec, a dot per test at its start time
// ---------------------------------------------------------------------------

export function Timeline({
  lanes,
  onPoint,
}: {
  lanes: { label: string; points: { id: string; t: number; verdict: DocVerdict; tip: string }[] }[]
  onPoint?: (id: string) => void
}) {
  const all = lanes.flatMap((l) => l.points.map((p) => p.t))
  if (all.length === 0) return <p className="ev-empty">No start times in the data.</p>
  const W = 1100
  const laneH = 24
  const left = 160
  const H = 24 + lanes.length * laneH + 22
  const t0 = Math.min(...all)
  const t1 = Math.max(...all)
  const x = linear(t0, t1 === t0 ? t0 + 1 : t1, left + 6, W - 16)
  const fmt = (t: number) => new Date(t).toISOString().slice(0, 16).replace('T', ' ')
  // Draw problems on top of passes.
  const order = (v: DocVerdict) => (v === 'pass' ? 0 : 1)
  return (
    <svg className="ev-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Test timeline">
      {lanes.map((l, i) => {
        const y = 24 + i * laneH + laneH / 2
        return (
          <g key={l.label}>
            <line x1={left} x2={W - 16} y1={y} y2={y} className="ev-grid" />
            <text className="ev-axis" x={left - 8} y={y} dy="0.32em" textAnchor="end">
              {l.label.length > 22 ? l.label.slice(0, 21) + '…' : l.label}
            </text>
            {[...l.points]
              .sort((a, b) => order(a.verdict) - order(b.verdict))
              .map((p) => (
                <circle
                  key={p.id}
                  className="ev-mark ev-dot"
                  cx={x(p.t)}
                  cy={y}
                  r={4}
                  fill={VERDICT_META[p.verdict].color}
                  onClick={onPoint ? () => onPoint(p.id) : undefined}
                >
                  <title>{p.tip}</title>
                </circle>
              ))}
          </g>
        )
      })}
      <g className="ev-axis">
        <text x={left} y={H - 6}>
          {fmt(t0)} UTC
        </text>
        <text x={W - 16} y={H - 6} textAnchor="end">
          {fmt(t1)} UTC
        </text>
      </g>
    </svg>
  )
}
