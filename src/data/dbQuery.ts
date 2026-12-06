import config from '../config.json'

export type QueryParamType = 'project' | 'phase' | 'date'
export type ListParamType = Exclude<QueryParamType, 'date'>

// Allowed values for list-based parameter types. Read from config.json for now;
// replace with a fetch from the DB later.
export const QUERY_PARAM_OPTIONS: Record<ListParamType, string[]> = {
  project: config.dbQuery.projects,
  phase: config.dbQuery.phases,
}

export const QUERY_PARAM_TYPES: { value: QueryParamType; label: string }[] = [
  { value: 'project', label: 'Project' },
  { value: 'phase', label: 'Phase' },
  { value: 'date', label: 'Date' },
]

// Field names in the MongoDB documents.
const FIELDS = { project: 'project', phase: 'phase', date: 'date' } as const

export interface QueryParam {
  id: string
  type: QueryParamType
  // project / phase: the selected option
  value: string
  // date: 'YYYY-MM-DD'. `to` empty means the single day `from`.
  from: string
  to: string
}

export function newQueryParam(id: string, type: QueryParamType): QueryParam {
  return {
    id,
    type,
    value: type === 'date' ? '' : (QUERY_PARAM_OPTIONS[type][0] ?? ''),
    from: '',
    to: '',
  }
}

// An inclusive range of whole days (UTC), as 'YYYY-MM-DD' strings.
export interface DateRange {
  from: string
  to: string
}

// The single query built from every parameter in the list.
// Values of the same type are OR-ed together; different types are AND-ed together.
export interface DbQuery {
  projects: string[]
  phases: string[]
  dates: DateRange[]
}

function uniqueValues(params: QueryParam[], type: ListParamType): string[] {
  const values = params
    .filter((p) => p.type === type)
    .map((p) => p.value.trim())
    .filter((v) => v !== '')
  return Array.from(new Set(values))
}

function dateRanges(params: QueryParam[]): DateRange[] {
  const ranges = new Map<string, DateRange>()
  for (const p of params) {
    if (p.type !== 'date' || !p.from) continue
    const to = p.to || p.from
    // Accept the two ends in either order.
    const range = p.from <= to ? { from: p.from, to } : { from: to, to: p.from }
    ranges.set(`${range.from}|${range.to}`, range)
  }
  return Array.from(ranges.values())
}

export function buildDbQuery(params: QueryParam[]): DbQuery {
  return {
    projects: uniqueValues(params, 'project'),
    phases: uniqueValues(params, 'phase'),
    dates: dateRanges(params),
  }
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
// Projects/phases use $in (OR). Several date ranges are combined with $or.
// Separate fields are implicitly AND-ed.
export function toMongoFilter(query: DbQuery): MongoFilter {
  const filter: MongoFilter = {}
  if (query.projects.length > 0) filter[FIELDS.project] = { $in: query.projects }
  if (query.phases.length > 0) filter[FIELDS.phase] = { $in: query.phases }

  const dateConditions = query.dates.map((r) => ({
    $gte: startOfDayUtc(r.from),
    $lt: startOfNextDayUtc(r.to),
  }))
  if (dateConditions.length === 1) {
    filter[FIELDS.date] = dateConditions[0]
  } else if (dateConditions.length > 1) {
    filter.$or = dateConditions.map((c) => ({ [FIELDS.date]: c }))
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
