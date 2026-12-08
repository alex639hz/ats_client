import type { IncomingMessage, ServerResponse } from 'node:http'
import { MongoClient } from 'mongodb'

// Connection settings. Override with environment variables, e.g.
//   MONGO_URL=mongodb://user:pass@host:27017/?authSource=admin
const MONGO_URL = process.env.MONGO_URL ?? 'mongodb://localhost:27017'
export const MONGO_DB = process.env.MONGO_DB ?? 'ATSDB'
const RUNTIME_COLLECTION = 'runtime'
const MAX_RECORDS = 500
const LOG_COLLECTION = 'log'
const MAX_LOG_RECORDS = 10
const HEARTBEAT_PROC = 'heartbeat'

let client: MongoClient | null = null

export function getClient(): MongoClient {
  if (!client) {
    client = new MongoClient(MONGO_URL, { serverSelectionTimeoutMS: 5000 })
  }
  return client
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

// GET /api/runtime            -> most recent documents from the 'runtime' collection
// GET /api/runtime/ST-01      -> the document whose _id is the station id (0 or 1 item)
export async function handleRuntimeRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    send(res, 405, { error: 'Method not allowed' })
    return
  }
  try {
    const collection = getClient().db(MONGO_DB).collection(RUNTIME_COLLECTION)
    // The middleware mount point (/api/runtime) is already stripped from req.url.
    const pathname = new URL(req.url ?? '', 'http://localhost').pathname
    const segment = pathname.replace(/^\/+/, '')
    const id = segment === '' ? null : decodeURIComponent(segment)
    const docs =
      id !== null
        ? await collection.find({ _id: id as never }).limit(1).toArray()
        : await collection.find({}).sort({ last_ping: -1 }).limit(MAX_RECORDS).toArray()
    send(res, 200, { records: docs })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    send(res, 500, { error: `Database query failed: ${message}` })
  }
}

// GET /api/logs/pc_123              -> newest 'log' documents of the station, newest first
// GET /api/logs/pc_123?heartbeat=1  -> same, including the heartbeat procedure's entries
export async function handleLogRequest(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== 'GET') {
    send(res, 405, { error: 'Method not allowed' })
    return
  }
  let stationId: string
  let includeHeartbeat: boolean
  try {
    // The middleware mount point (/api/logs) is already stripped from req.url.
    const url = new URL(req.url ?? '', 'http://localhost')
    stationId = decodeURIComponent(url.pathname.replace(/^\/+/, ''))
    includeHeartbeat = url.searchParams.get('heartbeat') === '1'
  } catch {
    send(res, 400, { error: 'Invalid URL' })
    return
  }
  if (stationId === '') {
    send(res, 400, { error: 'Station id is required' })
    return
  }
  try {
    const docs = await getClient()
      .db(MONGO_DB)
      .collection(LOG_COLLECTION)
      .find({
        station_id: stationId,
        ...(includeHeartbeat ? {} : { 'params.proc': { $ne: HEARTBEAT_PROC } }),
      })
      // _id grows with insertion time and is indexed; 'time' is not.
      .sort({ _id: -1 })
      .limit(MAX_LOG_RECORDS)
      .toArray()
    send(res, 200, { records: docs })
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    send(res, 500, { error: `Database query failed: ${message}` })
  }
}
