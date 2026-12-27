// One document from the MongoDB 'runtime' collection (written by the station engine).
export interface RuntimeRecord {
  _id: string
  start_time: string
  last_ping: string
  station_id?: string
  is_validating?: boolean
  // Details of the station, written by the station engine (free-form key/value pairs).
  station?: Record<string, unknown>
}

// A station counts as alive if its last heartbeat is newer than this.
export const ALIVE_WINDOW_MS = 10_000

export function isAlive(record: RuntimeRecord): boolean {
  const ping = Date.parse(record.last_ping)
  const now = (new Date()).getTime()
  const deltaT = now - ping
  return !Number.isNaN(ping) && deltaT <= ALIVE_WINDOW_MS
}

// Station id of a runtime record; _id holds the same value and covers records without station_id.
export function getStationId(record: RuntimeRecord): string {
  return record.station_id ?? record._id
}

// Project the station works on: station.project.name in the runtime record. '' when it names none.
export function getProject(record: RuntimeRecord): string {
  const project = record.station?.project
  const name =
    project !== null && typeof project === 'object' ? (project as { name?: unknown }).name : undefined
  return typeof name === 'string' ? name.trim() : ''
}

// Today's timestamps show only the time; older ones also show the date (local time).
export function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || '—'
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString([], { hourCycle: 'h23' })
    : date.toLocaleString([], { hourCycle: 'h23' })
}

// How long ago a timestamp was, e.g. '5s', '3m 20s', '2h 5m', '1d 4h'. '—' when unparseable.
export function formatElapsed(value: string, now: number = Date.now()): string {
  const time = Date.parse(value)
  if (Number.isNaN(time)) return '—'
  const total = Math.max(0, Math.floor((now - time) / 1000))
  const d = Math.floor(total / 86400)
  const h = Math.floor((total % 86400) / 3600)
  const m = Math.floor((total % 3600) / 60)
  const sec = total % 60
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${sec}s`
  return `${sec}s`
}

export async function fetchRuntimeRecords(): Promise<RuntimeRecord[]> {
  const res = await fetch('/api/runtime')
  const body = (await res.json().catch(() => null)) as
    | { records?: RuntimeRecord[]; error?: string }
    | null
  if (!res.ok || !body?.records) {
    throw new Error(body?.error ?? `HTTP ${res.status}`)
  }
  return body.records
}

// Flattens the record's 'station' field into label/value rows for display. Nested objects become
// dotted labels (e.g. 'os.name'); arrays and other values are shown as text.
export function stationDetailRows(record: RuntimeRecord): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = []
  function walk(value: unknown, path: string) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const entries = Object.entries(value as Record<string, unknown>)
      if (entries.length > 0) {
        for (const [k, v] of entries) walk(v, path ? `${path}.${k}` : k)
        return
      }
    }
    const text =
      value === null || value === undefined
        ? '—'
        : typeof value === 'object'
          ? JSON.stringify(value)
          : String(value)
    rows.push({ label: path, value: text })
  }
  const station = record.station as unknown
  if (station !== null && typeof station === 'object') walk(station, '')
  else if (station !== undefined && station !== null) rows.push({ label: 'station', value: String(station) })
  return rows
}
