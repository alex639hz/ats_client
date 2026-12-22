// One document from the MongoDB 'runtime' collection (written by the station engine).
export interface RuntimeRecord {
  _id: string
  start_time: string
  last_ping: string
  station_id?: string
  is_validating?: boolean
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

// Today's timestamps show only the time; older ones also show the date (local time).
export function formatTimestamp(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value || '—'
  const isToday = date.toDateString() === new Date().toDateString()
  return isToday
    ? date.toLocaleTimeString([], { hourCycle: 'h23' })
    : date.toLocaleString([], { hourCycle: 'h23' })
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
