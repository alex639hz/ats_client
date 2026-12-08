// In-memory matching of the MongoDB filters produced by toMongoFilter(), for the demo data source.
// Supports $and, $or, implicit equality and $eq $ne $gt $gte $lt $lte $in $nin $exists $regex.
// Like MongoDB, a dotted path through an array matches if any element matches.

import type { MongoFilter } from './query.ts'

// All values found at a dotted path, descending into arrays.
function valuesAt(obj: unknown, path: string[]): unknown[] {
  if (path.length === 0) return Array.isArray(obj) ? [obj, ...obj] : [obj]
  if (Array.isArray(obj)) return obj.flatMap((item) => valuesAt(item, path))
  if (obj === null || typeof obj !== 'object' || obj instanceof Date) return [undefined]
  return valuesAt((obj as Record<string, unknown>)[path[0]], path.slice(1))
}

function norm(v: unknown): unknown {
  return v instanceof Date ? v.getTime() : v
}

function eq(a: unknown, b: unknown): boolean {
  const x = norm(a)
  const y = norm(b)
  if (y === null) return x === null || x === undefined
  return x === y
}

function cmp(a: unknown, b: unknown): number | null {
  const x = norm(a)
  const y = norm(b)
  if (typeof x === 'number' && typeof y === 'number') return x - y
  if (typeof x === 'string' && typeof y === 'string') return x < y ? -1 : x > y ? 1 : 0
  return null
}

function isOperatorObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && Object.keys(v).some((k) => k.startsWith('$'))
}

function matchValue(values: unknown[], cond: unknown): boolean {
  if (!isOperatorObject(cond)) return values.some((v) => eq(v, cond))
  for (const [op, arg] of Object.entries(cond)) {
    switch (op) {
      case '$eq':
        if (!values.some((v) => eq(v, arg))) return false
        break
      case '$ne':
        if (values.some((v) => eq(v, arg))) return false
        break
      case '$gt':
      case '$gte':
      case '$lt':
      case '$lte': {
        const ok = values.some((v) => {
          const c = cmp(v, arg)
          if (c === null) return false
          return op === '$gt' ? c > 0 : op === '$gte' ? c >= 0 : op === '$lt' ? c < 0 : c <= 0
        })
        if (!ok) return false
        break
      }
      case '$in':
        if (!values.some((v) => (arg as unknown[]).some((a) => eq(v, a)))) return false
        break
      case '$nin':
        if (values.some((v) => (arg as unknown[]).some((a) => eq(v, a)))) return false
        break
      case '$exists': {
        const exists = values.some((v) => v !== undefined)
        if (exists !== Boolean(arg)) return false
        break
      }
      case '$regex': {
        const re = new RegExp(String(arg), String(cond.$options ?? '').replace('x', ''))
        if (!values.some((v) => typeof v === 'string' && re.test(v))) return false
        break
      }
      case '$options':
        break
      default:
        throw new Error(`Unsupported filter operator ${op}`)
    }
  }
  return true
}

export function matchFilter(doc: unknown, filter: MongoFilter): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$and') {
      if (!(cond as MongoFilter[]).every((f) => matchFilter(doc, f))) return false
    } else if (key === '$or') {
      if (!(cond as MongoFilter[]).some((f) => matchFilter(doc, f))) return false
    } else if (!matchValue(valuesAt(doc, key.split('.')), cond)) return false
  }
  return true
}
