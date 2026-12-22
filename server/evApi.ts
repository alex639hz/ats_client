// EV report API, served from the Vite dev / preview server at /api/ev/*.
// Read only: the only MongoDB calls are countDocuments, find and aggregate.
//
//   GET  /api/ev/specs                          spec files in specs/ with their problems
//   GET  /api/ev/fields?source=db|demo          field names for suggestions
//   GET  /api/ev/values?source=&field=&q=       distinct values of a field for suggestions
//   POST /api/ev/check   { query }              matching count + spec_names found + first records as raw JSON
//   POST /api/ev/report  { query }              verified documents for the report
//
// Settings (environment variables): MONGO_URL, MONGO_DB (see runtimeApi.ts),
// EV_COLLECTION (default: "ev.collection" in src/config.json, else "test"), EV_SPECS_DIR (default ./specs),
// EV_MAX_DOCS (default 20000).

import { readFileSync } from 'node:fs'
import { readFile, readdir } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { getClient, MONGO_DB } from './runtimeApi.ts'
import { makeDemoDocs } from '../src/ev/demoData.ts'
import { matchFilter } from '../src/ev/match.ts'
import {
  checkQuery,
  COMMON_FIELDS,
  filterPreview,
  isValidField,
  normalizeQuery,
  toMongoFilter,
  type DataSource,
  type EvQuery,
  type MongoFilter,
} from '../src/ev/query.ts'
import type { EvDoc, ReportData, ReportRow, SpecConfig, SpecInfo } from '../src/ev/types.ts'
import { getPath, validateSpec, verifyDoc } from '../src/ev/verify.ts'
import { EV_VERSION } from '../src/ev/version.ts'

// The collection with the test documents: EV_COLLECTION, else src/config.json "ev.collection", else "test".
// Read on every call so an edit to config.json applies without a restart.
function collectionName(): string {
  if (process.env.EV_COLLECTION) return process.env.EV_COLLECTION
  try {
    const name = JSON.parse(readFileSync(path.resolve('src/config.json'), 'utf8')).ev?.collection
    if (typeof name === 'string' && name) return name
  } catch {
    // No or unreadable config: use the default.
  }
  return 'test'
}
const SPECS_DIR = path.resolve(process.env.EV_SPECS_DIR ?? 'specs')
const MAX_DOCS = Number(process.env.EV_MAX_DOCS ?? 20000)
// How many matching documents the check returns as raw JSON for the Query page.
const SAMPLE_DOCS = 100
const SCHEMA_FILE = 'spec.schema.json'

// A message the user can act on; sent as a 400 instead of a 500.
class UserError extends Error {}

// ---------------------------------------------------------------------------
// Data sources
// ---------------------------------------------------------------------------

interface Source {
  label: string
  count(filter: MongoFilter): Promise<number>
  find(filter: MongoFilter, limit: number): Promise<EvDoc[]>
  specCounts(filter: MongoFilter): Promise<{ spec_name: string; count: number }[]>
  distinct(field: string): Promise<unknown[]>
  resultKeys(): Promise<{ topLevel: string[]; results: Record<string, string[]> }>
}

function mongoSource(): Source {
  const name = collectionName()
  const coll = () => getClient().db(MONGO_DB).collection(name)
  return {
    label: `${MONGO_DB}.${name}`,
    count: (filter) => coll().countDocuments(filter),
    async find(filter, limit) {
      return (await coll().find(filter).sort({ start_time: 1, _id: 1 }).limit(limit).toArray()) as EvDoc[]
    },
    async specCounts(filter) {
      const rows = await coll()
        .aggregate([{ $match: filter }, { $group: { _id: '$spec_name', count: { $sum: 1 } } }, { $sort: { _id: 1 } }])
        .toArray()
      return rows.map((r) => ({ spec_name: r._id === null || r._id === undefined ? '' : String(r._id), count: r.count as number }))
    },
    async distinct(field) {
      const rows = await coll()
        .aggregate([
          { $match: { [field]: { $exists: true } } },
          { $sort: { _id: -1 } },
          { $limit: 20000 },
          { $group: { _id: `$${field}` } },
          { $limit: 2000 },
        ])
        .toArray()
      return rows.flatMap((r) => (Array.isArray(r._id) ? r._id : [r._id]))
    },
    async resultKeys() {
      const rows = await coll()
        .aggregate([
          { $sort: { _id: -1 } },
          { $limit: 5000 },
          {
            $project: {
              spec_name: 1,
              top: { $map: { input: { $objectToArray: '$$ROOT' }, in: '$$this.k' } },
              keys: {
                $map: {
                  input: { $objectToArray: { $cond: [{ $eq: [{ $type: '$results' }, 'object'] }, '$results', {}] } },
                  in: '$$this.k',
                },
              },
            },
          },
          { $group: { _id: '$spec_name', keys: { $addToSet: '$keys' }, top: { $addToSet: '$top' } } },
        ])
        .toArray()
      const topLevel = new Set<string>()
      const results: Record<string, string[]> = {}
      for (const r of rows) {
        ;(r.top as string[][]).flat().forEach((k) => topLevel.add(k))
        results[String(r._id ?? '')] = [...new Set((r.keys as string[][]).flat())].sort()
      }
      return { topLevel: [...topLevel].sort(), results }
    },
  }
}

let demoCache: { day: string; docs: EvDoc[] } | null = null

async function demoDocs(): Promise<EvDoc[]> {
  const day = new Date().toISOString().slice(0, 10)
  if (demoCache?.day !== day) {
    let projects: string[] | undefined
    let phases: string[] | undefined
    try {
      const cfg = JSON.parse(await readFile(path.resolve('src/config.json'), 'utf8'))
      projects = cfg.dbQuery?.projects
      phases = cfg.dbQuery?.phases
    } catch {
      // Fall back to the generator's defaults.
    }
    demoCache = { day, docs: makeDemoDocs(projects, phases) }
  }
  return demoCache.docs
}

function demoSource(): Source {
  return {
    label: 'demo data',
    async count(filter) {
      return (await demoDocs()).filter((d) => matchFilter(d, filter)).length
    },
    async find(filter, limit) {
      return (await demoDocs()).filter((d) => matchFilter(d, filter)).slice(0, limit)
    },
    async specCounts(filter) {
      const counts = new Map<string, number>()
      for (const d of await demoDocs()) if (matchFilter(d, filter)) counts.set(d.spec_name ?? '', (counts.get(d.spec_name ?? '') ?? 0) + 1)
      return [...counts].sort().map(([spec_name, count]) => ({ spec_name, count }))
    },
    async distinct(field) {
      const out = new Set<unknown>()
      for (const d of await demoDocs()) {
        const parts = field.split('.')
        const v = parts[0] === 'power' && Array.isArray(d.power) ? d.power.map((p) => getPath(p, parts.slice(1).join('.'))) : [getPath(d, field)]
        v.forEach((x) => x !== undefined && out.add(x instanceof Date ? x.toISOString() : x))
      }
      return [...out]
    },
    async resultKeys() {
      const topLevel = new Set<string>()
      const results: Record<string, Set<string>> = {}
      for (const d of await demoDocs()) {
        Object.keys(d).forEach((k) => topLevel.add(k))
        const set = (results[d.spec_name ?? ''] ??= new Set())
        Object.keys(d.results ?? {}).forEach((k) => set.add(k))
      }
      return {
        topLevel: [...topLevel].sort(),
        results: Object.fromEntries(Object.entries(results).map(([k, v]) => [k, [...v].sort()])),
      }
    },
  }
}

function getSource(source: DataSource | string | null): Source {
  return source === 'demo' ? demoSource() : mongoSource()
}

// ---------------------------------------------------------------------------
// Specs
// ---------------------------------------------------------------------------

export async function loadSpecs(dir = SPECS_DIR): Promise<SpecInfo[]> {
  let files: string[]
  try {
    files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith('.json') && f !== SCHEMA_FILE).sort()
  } catch {
    return []
  }
  const out: SpecInfo[] = []
  for (const file of files) {
    let raw: unknown
    try {
      raw = JSON.parse(await readFile(path.join(dir, file), 'utf8'))
    } catch (err) {
      out.push({
        file,
        spec_name: file.replace(/\.json$/i, ''),
        version: '',
        spec: null,
        errors: [`Not valid JSON: ${err instanceof Error ? err.message : String(err)}`],
      })
      continue
    }
    const errors = validateSpec(raw, file)
    const r = (raw ?? {}) as Partial<SpecConfig>
    out.push({
      file,
      spec_name: typeof r.spec_name === 'string' ? r.spec_name : file.replace(/\.json$/i, ''),
      version: typeof r.version === 'string' ? r.version : '',
      description: typeof r.description === 'string' ? r.description : undefined,
      spec: errors.length ? null : (raw as SpecConfig),
      errors,
    })
  }
  return out
}

function specMessage(name: string, specs: SpecInfo[]): string {
  const info = specs.find((s) => s.spec_name === name)
  if (info && info.errors.length) return `specs/${info.file} has ${info.errors.length} problem(s). Fix them on the Spec configs page.`
  return name ? `There is no spec file for "${name}". Add specs/${name}.json.` : 'The document has no spec_name.'
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function parseQueryOrThrow(body: unknown): EvQuery {
  const q = normalizeQuery((body as { query?: unknown } | null)?.query)
  if (!q) throw new UserError('The request has no query. Build a query on the Query page first.')
  const errors = checkQuery(q)
  if (errors.length) throw new UserError(errors.join(' '))
  return q
}

export async function buildReport(q: EvQuery, source: Source = getSource(q.source)): Promise<ReportData> {
  const filter = toMongoFilter(q)
  const specs = await loadSpecs()
  const count = await source.count(filter)
  if (count > MAX_DOCS)
    throw new UserError(
      `The query matches ${count.toLocaleString('en-US')} documents; the limit is ${MAX_DOCS.toLocaleString('en-US')}. Add filters (dates, spec_name, ...) to narrow it.`,
    )
  const docs = await source.find(filter, MAX_DOCS + 1)
  // Every matching document exactly once, or stop.
  const ids = new Set(docs.map((d) => String(d._id)))
  if (docs.length !== count || ids.size !== docs.length)
    throw new UserError(
      `The data changed while the report was read (${count} counted, ${docs.length} read). Build the report again.`,
    )
  const bySpec = new Map(specs.filter((s) => s.spec).map((s) => [s.spec_name, s.spec as SpecConfig]))
  const rows: ReportRow[] = docs.map((doc) => {
    const name = typeof doc.spec_name === 'string' ? doc.spec_name : ''
    const spec = bySpec.get(name)
    return { ...doc, _id: String(doc._id), verification: verifyDoc(doc, spec, spec ? undefined : specMessage(name, specs)) }
  })
  return {
    version: EV_VERSION,
    generated_at: new Date().toISOString(),
    query: q,
    filter_preview: filterPreview(filter, q.source === 'demo' ? 'demo' : collectionName()),
    count,
    specs,
    rows,
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > 1_000_000) throw new UserError('The request is too large.')
    chunks.push(chunk as Buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
  } catch {
    throw new UserError('The request body is not valid JSON.')
  }
}

function dbHint(err: unknown, source: string | null): string {
  const message = err instanceof Error ? err.message : String(err)
  if (source !== 'demo' && /ECONNREFUSED|Server selection timed out|getaddrinfo/i.test(message))
    return `Cannot reach MongoDB (${message}). Check MONGO_URL, or switch the data source to demo data.`
  return `The request failed: ${message}`
}

export async function handleEvRequest(req: IncomingMessage, res: ServerResponse) {
  // The mount point (/api/ev) is already stripped from req.url.
  const url = new URL(req.url ?? '', 'http://localhost')
  const route = url.pathname.replace(/^\/+|\/+$/g, '')
  const sourceParam = url.searchParams.get('source')
  try {
    if (req.method === 'GET' && route === 'specs') {
      send(res, 200, { dir: SPECS_DIR, specs: await loadSpecs() })
    } else if (req.method === 'GET' && route === 'fields') {
      const source = getSource(sourceParam)
      const [keys, specs] = await Promise.all([source.resultKeys(), loadSpecs()])
      const results = new Set<string>()
      Object.values(keys.results).forEach((ks) => ks.forEach((k) => results.add(`results.${k}`)))
      specs.forEach((s) => Object.keys(s.spec?.fields ?? {}).forEach((k) => results.add(`results.${k}`)))
      const common = [...new Set([...COMMON_FIELDS, ...keys.topLevel.filter((k) => k !== '_id' && k !== 'results')])]
      send(res, 200, { source: source.label, common, results: [...results].sort() })
    } else if (req.method === 'GET' && route === 'values') {
      const field = url.searchParams.get('field') ?? ''
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      if (!isValidField(field)) throw new UserError(`"${field}" is not a valid field name.`)
      const values = (await getSource(sourceParam).distinct(field))
        .filter((v) => v !== null && v !== undefined && typeof v !== 'object')
        .map((v) => String(v))
      const unique = [...new Set(values)].filter((v) => v.toLowerCase().includes(q))
      unique.sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      send(res, 200, { field, values: unique.slice(0, 50), more: unique.length > 50 })
    } else if (req.method === 'POST' && route === 'check') {
      const q = parseQueryOrThrow(await readJson(req))
      const filter = toMongoFilter(q)
      const source = getSource(q.source)
      const [count, specCounts, specs, sample] = await Promise.all([
        source.count(filter),
        source.specCounts(filter),
        loadSpecs(),
        source.find(filter, SAMPLE_DOCS),
      ])
      send(res, 200, {
        source: source.label,
        count,
        limit: MAX_DOCS,
        // ObjectId and Date serialize to their hex / ISO strings.
        records: sample.map((d) => JSON.stringify(d)),
        filter_preview: filterPreview(filter, q.source === 'demo' ? 'demo' : collectionName()),
        spec_names: specCounts.map((s) => {
          const info = specs.find((x) => x.spec_name === s.spec_name)
          return { ...s, has_spec: !!info?.spec, spec_errors: info?.errors.length ?? 0 }
        }),
      })
    } else if (req.method === 'POST' && route === 'report') {
      const q = parseQueryOrThrow(await readJson(req))
      send(res, 200, await buildReport(q))
    } else {
      send(res, 404, { error: `Unknown EV API route: ${req.method} /api/ev/${route}` })
    }
  } catch (err) {
    if (err instanceof UserError) send(res, 400, { error: err.message })
    else send(res, 500, { error: dbHint(err, sourceParam ?? null) })
  }
}
