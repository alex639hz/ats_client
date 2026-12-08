// Report-side helpers: filtering, grouping and value extraction over verified rows.

import type { DocVerdict, FieldSpec, ReportRow, SpecConfig } from './types.ts'
import { VERDICTS, worstVerdict } from './verify.ts'

// Linked filters: clicking in one view sets these, and every view shows only matching rows.
export const FILTER_KEYS = ['spec_name', 'verdict', 'operator', 'session_id', 'skew', 'port', 'lane'] as const
export type FilterKey = (typeof FILTER_KEYS)[number]
export type Filters = Partial<Record<FilterKey, string>>

export const FILTER_LABELS: Record<FilterKey, string> = {
  spec_name: 'Spec',
  verdict: 'Verdict',
  operator: 'Operator',
  session_id: 'Session',
  skew: 'Skew',
  port: 'Port',
  lane: 'Lane',
}

export function rowKey(row: ReportRow, key: FilterKey): string {
  if (key === 'verdict') return row.verification.verdict
  const v = row[key]
  return v === undefined || v === null ? '' : String(v)
}

export function applyFilters(rows: ReportRow[], filters: Filters): ReportRow[] {
  const active = Object.entries(filters).filter(([, v]) => v !== undefined) as [FilterKey, string][]
  if (active.length === 0) return rows
  return rows.filter((r) => active.every(([k, v]) => rowKey(r, k) === v))
}

export type VerdictCounts = Record<DocVerdict, number> & { total: number }

export function countVerdicts(rows: ReportRow[]): VerdictCounts {
  const c = Object.fromEntries(VERDICTS.map((v) => [v, 0])) as VerdictCounts
  c.total = 0
  for (const r of rows) {
    c[r.verification.verdict]++
    c.total++
  }
  return c
}

// Pass share of the verified documents (no_spec excluded). null when nothing was verified.
export function yieldOf(c: VerdictCounts): number | null {
  const verified = c.total - c.no_spec
  return verified > 0 ? c.pass / verified : null
}

export function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>()
  for (const it of items) {
    const k = key(it)
    const list = m.get(k)
    if (list) list.push(it)
    else m.set(k, [it])
  }
  return m
}

export function naturalSort(a: string, b: string): number {
  return a.localeCompare(b, 'en', { numeric: true })
}

// The numeric value of a results field, or null.
export function numValue(row: ReportRow, field: string): number | null {
  const v = row.results?.[field]
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export function isNumericField(f: FieldSpec): boolean {
  return f.type === 'number' || f.type === 'int'
}

// The fields worth charting, the spec's preferred heatmap field first.
export function chartFields(spec: SpecConfig): string[] {
  const names = Object.entries(spec.fields)
    .filter(([, f]) => isNumericField(f))
    .map(([n]) => n)
  const preferred = names.find((n) => spec.fields[n].display?.chart === 'heatmap')
  return preferred ? [preferred, ...names.filter((n) => n !== preferred)] : names
}

export function fieldLabel(spec: SpecConfig, field: string): string {
  const f = spec.fields[field]
  const label = f?.display?.label ?? field
  return f?.unit ? `${label} (${f.unit})` : label
}

export function svrVoltage(row: ReportRow): number | null {
  const p = row.power?.find((x) => x.is_svr) ?? row.power?.[0]
  return typeof p?.voltage === 'number' ? p.voltage : null
}

export function startMs(row: ReportRow): number | null {
  if (!row.start_time) return null
  const t = new Date(row.start_time).getTime()
  return Number.isNaN(t) ? null : t
}

// Corner dimensions for the comparison chart.
export const CORNERS = {
  skew: { label: 'Skew', get: (r: ReportRow) => (r.skew ? String(r.skew) : '') },
  voltage: { label: 'Voltage (SVR)', get: (r: ReportRow) => { const v = svrVoltage(r); return v === null ? '' : `${v} V` } },
  t_junction: { label: 'Tj', get: (r: ReportRow) => { const t = r.thermal?.t_junction; return typeof t === 'number' ? `${t} °C` : '' } },
  operator: { label: 'Operator', get: (r: ReportRow) => String(r.operator ?? '') },
  port: { label: 'Port', get: (r: ReportRow) => String(r.port ?? '') },
  session: { label: 'Session', get: (r: ReportRow) => String(r.session_id ?? '') },
} as const
export type CornerKey = keyof typeof CORNERS

// Worst verdict and smallest margin of one field across rows (for a heatmap cell).
export function cellSummary(rows: ReportRow[], field: string): { verdict: DocVerdict | null; margin: number | null; n: number } {
  const verdicts: DocVerdict[] = []
  let margin: number | null = null
  for (const r of rows) {
    const f = r.verification.fields[field]
    if (!f) continue
    verdicts.push(f.verdict)
    if (typeof f.margin === 'number') margin = margin === null ? f.margin : Math.min(margin, f.margin)
  }
  return { verdict: verdicts.length ? worstVerdict(verdicts) : null, margin, n: verdicts.length }
}

export function fmtValue(v: unknown): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'number') {
    if (v === 0) return '0'
    const a = Math.abs(v)
    if (a < 1e-3 || a >= 1e6) return v.toExponential(2)
    return String(Number(v.toPrecision(5)))
  }
  if (Array.isArray(v)) return `[${v.map(fmtValue).join(', ')}]`
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}

export function fmtTime(v: unknown): string {
  if (!v) return ''
  const d = new Date(v as string)
  if (Number.isNaN(d.getTime())) return String(v)
  return d.toISOString().slice(0, 16).replace('T', ' ')
}
