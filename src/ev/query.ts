// The EV query: top-bar context (project, phase, dates) plus query-builder rows.
// The server turns it into a MongoDB filter; the browser never sends a raw filter.

export const OPS = ['EQ', 'NE', 'GT', 'LT', 'GTE', 'LTE', 'IN', 'NIN', 'EXISTS', 'MATCHES'] as const
export type Op = (typeof OPS)[number]

export const OP_LABELS: Record<Op, string> = {
  EQ: '=',
  NE: '≠',
  GT: '>',
  LT: '<',
  GTE: '≥',
  LTE: '≤',
  IN: 'in list',
  NIN: 'not in list',
  EXISTS: 'exists',
  MATCHES: 'matches regex',
}

export interface QueryRow {
  op: Op
  field: string
  value: string
}

export type DataSource = 'db' | 'demo'

export interface EvQuery {
  source: DataSource
  project: string
  phase: string
  // Inclusive whole days (UTC) as 'YYYY-MM-DD'; null = any date.
  date: { from: string; to: string } | null
  rows: QueryRow[]
}

// Common fields of every test document (used for suggestions).
export const COMMON_FIELDS = [
  'project',
  'phase',
  'spec_name',
  'test_name',
  'operator',
  'port',
  'lane',
  'skew',
  'session_id',
  'start_time',
  'duration',
  'thermal.t_ambient',
  'thermal.t_junction',
  'power.voltage',
  'power.amper',
  'power.is_svr',
]

export const DATE_FIELD = 'start_time'

export type MongoFilter = Record<string, unknown>

const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)*$/
const DATE_RE = /^\d{4}-\d{2}-\d{2}([T ][\d:.]+Z?)?$/

export function isValidField(field: string): boolean {
  return FIELD_RE.test(field)
}

function isDateField(field: string): boolean {
  return field === DATE_FIELD || field.endsWith('_time') || field.endsWith('_at')
}

function toDate(s: string): Date | null {
  if (!DATE_RE.test(s)) return null
  const d = new Date(s.length === 10 ? `${s}T00:00:00.000Z` : s)
  return Number.isNaN(d.getTime()) ? null : d
}

// The values a typed text can mean: "3" matches the string "3" and the number 3.
function variants(field: string, raw: string): unknown[] {
  const s = raw.trim()
  const out: unknown[] = [s]
  if (s !== '' && Number.isFinite(Number(s))) out.push(Number(s))
  if (s === 'true') out.push(true)
  if (s === 'false') out.push(false)
  if (s === 'null') out.push(null)
  if (isDateField(field)) {
    const d = toDate(s)
    if (d) out.push(d)
  }
  return out
}

// A single typed value for ordering operators: number, date, or text.
function orderValue(field: string, raw: string): unknown {
  const s = raw.trim()
  if (isDateField(field)) {
    const d = toDate(s)
    if (d) return d
  }
  if (s !== '' && Number.isFinite(Number(s))) return Number(s)
  return s
}

function splitList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s !== '')
}

// "/abc/i" -> { pattern: 'abc', flags: 'i' }; plain text -> case-insensitive pattern.
export function parseRegex(raw: string): { pattern: string; flags: string } {
  const m = /^\/(.*)\/([imsx]*)$/.exec(raw.trim())
  if (m) return { pattern: m[1], flags: m[2] }
  return { pattern: raw.trim(), flags: 'i' }
}

function rowCondition(row: QueryRow): unknown {
  const { op, field, value } = row
  switch (op) {
    case 'EQ': {
      const v = variants(field, value)
      return v.length === 1 ? v[0] : { $in: v }
    }
    case 'NE':
      return { $nin: variants(field, value) }
    case 'GT':
      return { $gt: orderValue(field, value) }
    case 'LT':
      return { $lt: orderValue(field, value) }
    case 'GTE':
      return { $gte: orderValue(field, value) }
    case 'LTE':
      return { $lte: orderValue(field, value) }
    case 'IN':
      return { $in: splitList(value).flatMap((v) => variants(field, v)) }
    case 'NIN':
      return { $nin: splitList(value).flatMap((v) => variants(field, v)) }
    case 'EXISTS':
      return { $exists: value.trim().toLowerCase() !== 'false' }
    case 'MATCHES': {
      const { pattern, flags } = parseRegex(value)
      return { $regex: pattern, $options: flags }
    }
  }
}

// Problems in a query that stop it from running. Empty list = OK.
export function checkQuery(q: EvQuery): string[] {
  const errors: string[] = []
  if (q.source !== 'db' && q.source !== 'demo') errors.push('Pick a data source: database or demo data.')
  q.rows.forEach((row, i) => {
    const n = i + 1
    if (!OPS.includes(row.op)) errors.push(`Row ${n}: unknown operator "${row.op}".`)
    if (!isValidField(row.field))
      errors.push(`Row ${n}: "${row.field}" is not a valid field name. Use letters, digits, _ and dots, e.g. results.eye_height_mv.`)
    if (row.op !== 'EXISTS' && row.value.trim() === '') errors.push(`Row ${n}: enter a value.`)
    if ((row.op === 'IN' || row.op === 'NIN') && splitList(row.value).length === 0)
      errors.push(`Row ${n}: enter one or more values separated by commas.`)
    if (row.op === 'MATCHES') {
      const { pattern, flags } = parseRegex(row.value)
      try {
        new RegExp(pattern, flags.replace('x', ''))
      } catch {
        errors.push(`Row ${n}: "${row.value}" is not a valid regular expression.`)
      }
    }
  })
  if (q.date) {
    if (!toDate(q.date.from)) errors.push('The "from" date is not valid.')
    if (q.date.to && !toDate(q.date.to)) errors.push('The "to" date is not valid.')
  }
  return errors
}

function startOfDayUtc(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`)
}

function startOfNextDayUtc(day: string): Date {
  const d = startOfDayUtc(day)
  d.setUTCDate(d.getUTCDate() + 1)
  return d
}

// The MongoDB filter for a query. Call checkQuery() first.
export function toMongoFilter(q: EvQuery): MongoFilter {
  const parts: MongoFilter[] = []
  if (q.project) parts.push({ project: q.project })
  if (q.phase) parts.push({ phase: q.phase })
  if (q.date && q.date.from) {
    const to = q.date.to || q.date.from
    const [a, b] = q.date.from <= to ? [q.date.from, to] : [to, q.date.from]
    parts.push({ [DATE_FIELD]: { $gte: startOfDayUtc(a), $lt: startOfNextDayUtc(b) } })
  }
  for (const row of q.rows) parts.push({ [row.field]: rowCondition(row) })
  if (parts.length === 0) return {}
  if (parts.length === 1) return parts[0]
  return { $and: parts }
}

// Mongo-shell style text of the filter, for display.
export function filterPreview(filter: MongoFilter, collection = 'test'): string {
  const json = JSON.stringify(
    filter,
    function (this: Record<string, unknown>, key, value) {
      const raw = this[key]
      return raw instanceof Date ? `__ISODATE__${raw.toISOString()}` : value
    },
    2,
  )
  return `db.${collection}.find(${json.replace(/"__ISODATE__([^"]+)"/g, 'ISODate("$1")')})`
}

// URL-safe text form of a query (base64 of its JSON), for links and saved queries.
export function encodeQuery(q: EvQuery): string {
  const bytes = new TextEncoder().encode(JSON.stringify(q))
  let bin = ''
  bytes.forEach((b) => (bin += String.fromCharCode(b)))
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function decodeQuery(text: string): EvQuery | null {
  try {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
    return normalizeQuery(JSON.parse(new TextDecoder().decode(bytes)))
  } catch {
    return null
  }
}

// Accepts any parsed JSON and returns a well-formed query (or null).
export function normalizeQuery(raw: unknown): EvQuery | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const rows = Array.isArray(r.rows)
    ? r.rows
        .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
        .map((x) => ({
          op: (OPS.includes(x.op as Op) ? x.op : 'EQ') as Op,
          field: String(x.field ?? ''),
          value: String(x.value ?? ''),
        }))
    : []
  const d = r.date as Record<string, unknown> | null | undefined
  return {
    source: r.source === 'demo' ? 'demo' : 'db',
    project: String(r.project ?? ''),
    phase: String(r.phase ?? ''),
    date: d && typeof d === 'object' && d.from ? { from: String(d.from), to: String(d.to ?? '') } : null,
    rows,
  }
}
