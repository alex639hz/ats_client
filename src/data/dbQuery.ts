import config from '../config.json'

// Allowed projects / phases. Read from config.json for now; replace with a fetch
// from the DB later. The selected project and phase live in the top bar.
export const PROJECTS: string[] = config.dbQuery.projects
export const PHASES: string[] = config.dbQuery.phases

// Field names in the MongoDB documents.
const FIELDS = { project: 'project', phase: 'phase', date: 'date' } as const

// An inclusive range of whole days (UTC), as 'YYYY-MM-DD' strings.
// `to` empty means the single day `from`.
export interface DateRange {
  from: string
  to: string
}

// Today as 'YYYY-MM-DD' in local time, the default top-bar date.
export function today(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// The single query, built from the top-bar project, phase and date range.
export interface DbQuery {
  project: string
  phase: string
  date: DateRange | null
}

export function buildDbQuery(project: string, phase: string, date: DateRange): DbQuery {
  if (!date.from) return { project, phase, date: null }
  const to = date.to || date.from
  // Accept the two ends in either order.
  const range = date.from <= to ? { from: date.from, to } : { from: to, to: date.from }
  return { project, phase, date: range }
}

function startOfDayUtc(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`)
}

function startOfNextDayUtc(day: string): Date {
  const d = startOfDayUtc(day)
  d.setUTCDate(d.getUTCDate() + 1)
  return d
}

export type MongoFilter = Record<string, unknown>

// MongoDB filter for the query, ready to pass to collection.find().
// Project and phase are exact matches; the date is a whole-day range.
// Separate fields are implicitly AND-ed.
export function toMongoFilter(query: DbQuery): MongoFilter {
  const filter: MongoFilter = {}
  if (query.project) filter[FIELDS.project] = query.project
  if (query.phase) filter[FIELDS.phase] = query.phase

  if (query.date) {
    filter[FIELDS.date] = {
      $gte: startOfDayUtc(query.date.from),
      $lt: startOfNextDayUtc(query.date.to),
    }
  }
  return filter
}

// Human-readable mongo shell preview of the query, for display.
export function toMongoPreview(query: DbQuery, collection = 'records'): string {
  const json = JSON.stringify(
    toMongoFilter(query),
    function (this: Record<string, unknown>, key, value) {
      const raw = this[key]
      return raw instanceof Date ? `__ISODATE__${raw.toISOString()}` : value
    },
    2,
  )
  const shell = json.replace(/"__ISODATE__([^"]+)"/g, 'ISODate("$1")')
  return `db.${collection}.find(${shell})`
}
