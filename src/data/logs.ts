// One document from the MongoDB 'log' collection (written by ats_server: mongo_log.py).
export interface LogRecord {
  _id: string
  station_id: string
  time: string
  level: string
  logger: string
  msg: string
  // Engine records keep their details here; values Mongo cannot store arrive as text.
  params?: unknown
}

export interface LogDetails {
  proc: string
  step: string
  message: string
}

// Engine records have msg "-" and carry the real text in params.
export function getLogDetails(record: LogRecord): LogDetails {
  const { params } = record
  const isObject = typeof params === 'object' && params !== null && !Array.isArray(params)
  const fields = isObject ? (params as Record<string, unknown>) : {}
  const text = (value: unknown): string =>
    value === undefined || value === null ? '' : typeof value === 'string' ? value : JSON.stringify(value)

  const parts = record.msg && record.msg !== '-' ? [record.msg] : []
  // Show the whole params value when it has no msg of its own.
  const detail = text(isObject && 'msg' in fields ? fields.msg : params)
  if (detail) parts.push(detail)
  return { proc: text(fields.proc), step: text(fields.step), message: parts.join(' ') }
}

// Newest log records of the station, newest first.
export async function fetchLogs(
  stationId: string,
  includeHeartbeat: boolean,
  signal?: AbortSignal,
): Promise<LogRecord[]> {
  const query = includeHeartbeat ? '?heartbeat=1' : ''
  const res = await fetch(`/api/logs/${encodeURIComponent(stationId)}${query}`, { signal })
  const body = (await res.json().catch(() => null)) as { records?: LogRecord[]; error?: string } | null
  if (!res.ok || !body?.records) {
    throw new Error(body?.error ?? `HTTP ${res.status}`)
  }
  return body.records
}
