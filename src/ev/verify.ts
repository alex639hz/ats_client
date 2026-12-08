// Spec validation and document verification. Pure functions, shared by server, UI and tests.

import type {
  Check,
  Condition,
  DocVerdict,
  EvDoc,
  FieldResult,
  FieldSpec,
  FieldType,
  SpecConfig,
  Verdict,
  Verification,
} from './types.ts'

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// Reads a dotted path such as "thermal.t_junction" from a document.
export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj
  for (const part of path.split('.')) {
    if (cur === null || typeof cur !== 'object') return undefined
    cur = (cur as Record<string, unknown>)[part]
  }
  return cur
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date)
}

function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v)
}

// Worst-first ranking. missing / invalid rank above fail: they point at automation or spec bugs.
const VERDICT_RANK: Record<DocVerdict, number> = {
  pass: 0,
  warn: 1,
  fail: 2,
  missing: 3,
  invalid: 4,
  no_spec: 5,
}

export const VERDICTS: DocVerdict[] = ['pass', 'warn', 'fail', 'missing', 'invalid', 'no_spec']

export function worstVerdict(verdicts: DocVerdict[]): DocVerdict {
  let worst: DocVerdict = 'pass'
  for (const v of verdicts) if (VERDICT_RANK[v] > VERDICT_RANK[worst]) worst = v
  return worst
}

export function verdictRank(v: DocVerdict): number {
  return VERDICT_RANK[v]
}

// Short number format for limit text: 15, 0.3, 1e-12.
export function fmtNum(n: number): string {
  if (n === 0) return '0'
  const abs = Math.abs(n)
  if (abs < 1e-3 || abs >= 1e6) return n.toExponential().replace(/\.?0+e/, 'e').replace('e+', 'e')
  return String(Number(n.toPrecision(6)))
}

// ---------------------------------------------------------------------------
// Spec validation
// ---------------------------------------------------------------------------

const FIELD_TYPES: FieldType[] = ['number', 'int', 'bool', 'string', 'enum', 'array']
const NUMBER_CHECKS = ['min', 'max', 'min_excl', 'max_excl', 'warn_min', 'warn_max', 'nominal', 'tol', 'tol_pct', 'equals', 'in']
export const CHECKS_BY_TYPE: Record<FieldType, string[]> = {
  number: NUMBER_CHECKS,
  int: NUMBER_CHECKS,
  bool: ['equals'],
  string: ['equals', 'in', 'regex'],
  enum: ['equals', 'in'],
  array: ['len_min', 'len_max', 'each'],
}
const NUMERIC_CHECK_KEYS = new Set(['min', 'max', 'min_excl', 'max_excl', 'warn_min', 'warn_max', 'nominal', 'tol', 'tol_pct', 'len_min', 'len_max'])
const FIELD_KEYS = new Set(['type', 'unit', 'required', 'severity', 'description', 'values', 'check', 'display'])
const SPEC_KEYS = new Set(['$schema', 'spec_name', 'version', 'description', 'key', 'fields', 'overrides'])
const CONDITION_OPS = new Set(['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'in'])

function valueMatchesType(v: unknown, type: FieldType, values?: unknown[]): boolean {
  switch (type) {
    case 'number':
      return isNum(v)
    case 'int':
      return Number.isInteger(v)
    case 'bool':
      return typeof v === 'boolean'
    case 'string':
      return typeof v === 'string'
    case 'enum':
      return values ? values.includes(v as string | number) : typeof v === 'string' || isNum(v)
    case 'array':
      return Array.isArray(v)
  }
}

function validateCheck(check: unknown, type: FieldType, values: unknown[] | undefined, where: string, errors: string[]) {
  if (!isPlainObject(check)) {
    errors.push(`${where}: "check" must be an object.`)
    return
  }
  const allowed = CHECKS_BY_TYPE[type]
  for (const [key, val] of Object.entries(check)) {
    if (!allowed.includes(key)) {
      errors.push(`${where}: unknown check "${key}" for type ${type}. Allowed: ${allowed.join(', ')}.`)
      continue
    }
    if (NUMERIC_CHECK_KEYS.has(key) && !isNum(val)) {
      errors.push(`${where}: check "${key}" must be a number.`)
    } else if ((key === 'tol' || key === 'tol_pct' || key === 'len_min' || key === 'len_max') && isNum(val) && val < 0) {
      errors.push(`${where}: check "${key}" must not be negative.`)
    } else if (key === 'equals' && !valueMatchesType(val, type, values)) {
      errors.push(`${where}: check "equals" must be a ${type === 'enum' ? 'value listed in "values"' : type}.`)
    } else if (key === 'in') {
      if (!Array.isArray(val) || val.length === 0) errors.push(`${where}: check "in" must be a non-empty list.`)
      else if (val.some((x) => !valueMatchesType(x, type, values)))
        errors.push(`${where}: every value in check "in" must be a ${type === 'enum' ? 'value listed in "values"' : type}.`)
    } else if (key === 'regex') {
      if (typeof val !== 'string') errors.push(`${where}: check "regex" must be a string.`)
      else {
        try {
          new RegExp(val)
        } catch {
          errors.push(`${where}: check "regex" is not a valid regular expression.`)
        }
      }
    } else if (key === 'each') {
      validateCheck(val, 'number', undefined, `${where}.each`, errors)
    }
  }
  const c = check as Check
  if (c.nominal !== undefined && c.tol === undefined && c.tol_pct === undefined)
    errors.push(`${where}: "nominal" needs "tol" or "tol_pct".`)
  if ((c.tol !== undefined || c.tol_pct !== undefined) && c.nominal === undefined)
    errors.push(`${where}: "tol" / "tol_pct" need "nominal".`)
  if (c.tol !== undefined && c.tol_pct !== undefined) errors.push(`${where}: use "tol" or "tol_pct", not both.`)
  const lo = c.min ?? c.min_excl
  const hi = c.max ?? c.max_excl
  if (isNum(lo) && isNum(hi) && lo > hi) errors.push(`${where}: the lower limit is above the upper limit.`)
  if (isNum(c.warn_min) && isNum(lo) && c.warn_min < lo) errors.push(`${where}: "warn_min" must not be below the lower limit.`)
  if (isNum(c.warn_max) && isNum(hi) && c.warn_max > hi) errors.push(`${where}: "warn_max" must not be above the upper limit.`)
}

function validateFieldProps(
  name: string,
  field: Record<string, unknown>,
  type: FieldType,
  values: unknown[] | undefined,
  where: string,
  errors: string[],
) {
  for (const key of Object.keys(field)) {
    if (!FIELD_KEYS.has(key)) errors.push(`${where}: unknown property "${key}" in field "${name}".`)
  }
  if (field.unit !== undefined && typeof field.unit !== 'string') errors.push(`${where}: "unit" must be a string.`)
  if (field.description !== undefined && typeof field.description !== 'string')
    errors.push(`${where}: "description" must be a string.`)
  if (field.required !== undefined && typeof field.required !== 'boolean') errors.push(`${where}: "required" must be true or false.`)
  if (field.severity !== undefined && !['fail', 'warn', 'info'].includes(field.severity as string))
    errors.push(`${where}: "severity" must be fail, warn or info.`)
  if (field.display !== undefined) {
    if (!isPlainObject(field.display)) errors.push(`${where}: "display" must be an object.`)
    else {
      for (const [k, v] of Object.entries(field.display)) {
        if (k === 'scale') {
          if (v !== 'linear' && v !== 'log') errors.push(`${where}: display "scale" must be linear or log.`)
        } else if (k === 'chart' || k === 'label') {
          if (typeof v !== 'string') errors.push(`${where}: display "${k}" must be a string.`)
        } else errors.push(`${where}: unknown display property "${k}".`)
      }
    }
  }
  if (field.check !== undefined) validateCheck(field.check, type, values, where, errors)
}

// Returns a list of problems in a spec config; an empty list means the spec is valid.
export function validateSpec(spec: unknown, fileName?: string): string[] {
  const errors: string[] = []
  if (!isPlainObject(spec)) return ['The spec must be a JSON object.']

  for (const key of Object.keys(spec)) {
    if (!SPEC_KEYS.has(key)) errors.push(`Unknown top-level property "${key}".`)
  }
  if (typeof spec.spec_name !== 'string' || spec.spec_name === '') errors.push('"spec_name" must be a non-empty string.')
  else if (fileName && fileName.replace(/\.json$/i, '') !== spec.spec_name)
    errors.push(`The file name must be ${spec.spec_name}.json to match "spec_name".`)
  if (typeof spec.version !== 'string' || spec.version === '') errors.push('"version" must be a non-empty string, e.g. "1.0.0".')
  if (spec.description !== undefined && typeof spec.description !== 'string') errors.push('"description" must be a string.')
  if (spec.key !== undefined && (!Array.isArray(spec.key) || spec.key.some((k) => typeof k !== 'string')))
    errors.push('"key" must be a list of field names.')

  if (!isPlainObject(spec.fields) || Object.keys(spec.fields).length === 0) {
    errors.push('"fields" must be an object with at least one field.')
    return errors
  }
  const fields = spec.fields as Record<string, unknown>
  for (const [name, raw] of Object.entries(fields)) {
    const where = `fields.${name}`
    if (!isPlainObject(raw)) {
      errors.push(`${where}: must be an object.`)
      continue
    }
    const type = raw.type as FieldType
    if (!FIELD_TYPES.includes(type)) {
      errors.push(`${where}: "type" must be one of ${FIELD_TYPES.join(', ')}.`)
      continue
    }
    let values: unknown[] | undefined
    if (type === 'enum') {
      if (!Array.isArray(raw.values) || raw.values.length === 0) errors.push(`${where}: an enum field needs a non-empty "values" list.`)
      else values = raw.values
    } else if (raw.values !== undefined) errors.push(`${where}: "values" is only for enum fields.`)
    validateFieldProps(name, raw, type, values, where, errors)
  }

  if (spec.overrides !== undefined) {
    if (!Array.isArray(spec.overrides)) errors.push('"overrides" must be a list.')
    else
      spec.overrides.forEach((rule, i) => {
        const where = `overrides[${i}]`
        if (!isPlainObject(rule)) {
          errors.push(`${where}: must be an object.`)
          return
        }
        for (const key of Object.keys(rule))
          if (key !== 'when' && key !== 'fields') errors.push(`${where}: unknown property "${key}".`)
        if (!isPlainObject(rule.when) || Object.keys(rule.when).length === 0)
          errors.push(`${where}: "when" must be an object with at least one condition.`)
        else
          for (const [path, cond] of Object.entries(rule.when)) {
            if (isPlainObject(cond)) {
              for (const op of Object.keys(cond))
                if (!CONDITION_OPS.has(op)) errors.push(`${where}.when.${path}: unknown operator "${op}". Use ${[...CONDITION_OPS].join(', ')}.`)
            } else if (Array.isArray(cond)) errors.push(`${where}.when.${path}: use { "in": [...] } for a list.`)
          }
        if (!isPlainObject(rule.fields)) errors.push(`${where}: "fields" must be an object.`)
        else
          for (const [name, partial] of Object.entries(rule.fields)) {
            const base = fields[name]
            const fwhere = `${where}.fields.${name}`
            if (!isPlainObject(base) || !FIELD_TYPES.includes(base.type as FieldType)) {
              errors.push(`${fwhere}: there is no field "${name}" in "fields".`)
              continue
            }
            if (!isPlainObject(partial)) {
              errors.push(`${fwhere}: must be an object.`)
              continue
            }
            if ('type' in partial) errors.push(`${fwhere}: an override cannot change "type".`)
            const { type: _ignored, ...rest } = partial
            void _ignored
            validateFieldProps(name, rest, base.type as FieldType, base.values as unknown[] | undefined, fwhere, errors)
          }
      })
  }
  return errors
}

// ---------------------------------------------------------------------------
// Overrides
// ---------------------------------------------------------------------------

function compare(a: unknown, b: unknown): number | null {
  const av = a instanceof Date ? a.getTime() : a
  const bv = b instanceof Date ? b.getTime() : b
  if (isNum(av) && isNum(bv)) return av - bv
  if (typeof av === 'string' && typeof bv === 'string') return av < bv ? -1 : av > bv ? 1 : 0
  return null
}

export function matchesCondition(value: unknown, cond: Condition): boolean {
  if (!isPlainObject(cond)) return value === cond || (value === undefined && cond === null)
  for (const [op, target] of Object.entries(cond)) {
    const c = compare(value, target)
    switch (op) {
      case 'eq':
        if (value !== target) return false
        break
      case 'ne':
        if (value === target) return false
        break
      case 'gt':
        if (c === null || c <= 0) return false
        break
      case 'gte':
        if (c === null || c < 0) return false
        break
      case 'lt':
        if (c === null || c >= 0) return false
        break
      case 'lte':
        if (c === null || c > 0) return false
        break
      case 'in':
        if (!Array.isArray(target) || !target.includes(value)) return false
        break
      default:
        return false
    }
  }
  return true
}

// The spec fields with the first matching override applied, and that override's index.
export function effectiveFields(spec: SpecConfig, doc: EvDoc): { fields: Record<string, FieldSpec>; override?: number } {
  const rules = spec.overrides ?? []
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i]
    const hit = Object.entries(rule.when).every(([path, cond]) => matchesCondition(getPath(doc, path), cond))
    if (!hit) continue
    const fields: Record<string, FieldSpec> = { ...spec.fields }
    for (const [name, partial] of Object.entries(rule.fields)) {
      if (fields[name]) fields[name] = { ...fields[name], ...partial, type: fields[name].type }
    }
    return { fields, override: i }
  }
  return { fields: spec.fields }
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

interface CheckOutcome {
  failures: string[]
  warn: boolean
  margin: number | null
  limit: string
}

function withUnit(n: number, unit?: string): string {
  return unit ? `${fmtNum(n)} ${unit}` : fmtNum(n)
}

// Describes a check as short text, e.g. ">= 15 mV" or "100 MHz ± 0.03%".
export function describeCheck(check: Check | undefined, unit?: string): string {
  if (!check) return ''
  const parts: string[] = []
  if (isNum(check.min)) parts.push(`>= ${withUnit(check.min, unit)}`)
  if (isNum(check.min_excl)) parts.push(`> ${withUnit(check.min_excl, unit)}`)
  if (isNum(check.max)) parts.push(`<= ${withUnit(check.max, unit)}`)
  if (isNum(check.max_excl)) parts.push(`< ${withUnit(check.max_excl, unit)}`)
  if (isNum(check.nominal)) {
    if (isNum(check.tol_pct)) parts.push(`${withUnit(check.nominal, unit)} ± ${fmtNum(check.tol_pct)}%`)
    else if (isNum(check.tol)) parts.push(`${withUnit(check.nominal, unit)} ± ${withUnit(check.tol, unit)}`)
  }
  if (check.equals !== undefined) parts.push(`= ${JSON.stringify(check.equals)}`)
  if (Array.isArray(check.in)) parts.push(`in [${check.in.map((v) => JSON.stringify(v)).join(', ')}]`)
  if (typeof check.regex === 'string') parts.push(`matches /${check.regex}/`)
  if (isNum(check.len_min)) parts.push(`length >= ${check.len_min}`)
  if (isNum(check.len_max)) parts.push(`length <= ${check.len_max}`)
  if (check.each) parts.push(`each ${describeCheck(check.each, unit)}`)
  return parts.join(', ')
}

function minMargin(a: number | null, b: number): number {
  return a === null ? b : Math.min(a, b)
}

function runCheck(value: unknown, check: Check, unit?: string): CheckOutcome {
  const failures: string[] = []
  let warn = false
  let margin: number | null = null

  if (isNum(value)) {
    if (isNum(check.min)) {
      margin = minMargin(margin, value - check.min)
      if (value < check.min) failures.push(`below ${withUnit(check.min, unit)}`)
    }
    if (isNum(check.min_excl)) {
      margin = minMargin(margin, value - check.min_excl)
      if (value <= check.min_excl) failures.push(`not above ${withUnit(check.min_excl, unit)}`)
    }
    if (isNum(check.max)) {
      margin = minMargin(margin, check.max - value)
      if (value > check.max) failures.push(`above ${withUnit(check.max, unit)}`)
    }
    if (isNum(check.max_excl)) {
      margin = minMargin(margin, check.max_excl - value)
      if (value >= check.max_excl) failures.push(`not below ${withUnit(check.max_excl, unit)}`)
    }
    if (isNum(check.nominal)) {
      const tol = isNum(check.tol) ? check.tol : isNum(check.tol_pct) ? (Math.abs(check.nominal) * check.tol_pct) / 100 : 0
      const m = tol - Math.abs(value - check.nominal)
      margin = minMargin(margin, m)
      if (m < 0) failures.push(`outside ${describeCheck({ nominal: check.nominal, tol: check.tol, tol_pct: check.tol_pct }, unit)}`)
    }
    if (failures.length === 0) {
      if (isNum(check.warn_min) && value < check.warn_min) warn = true
      if (isNum(check.warn_max) && value > check.warn_max) warn = true
    }
  }
  if (check.equals !== undefined && value !== check.equals) failures.push(`not equal to ${JSON.stringify(check.equals)}`)
  if (Array.isArray(check.in) && !check.in.includes(value)) failures.push('not in the allowed list')
  if (typeof check.regex === 'string' && typeof value === 'string' && !new RegExp(check.regex).test(value))
    failures.push(`does not match /${check.regex}/`)
  if (Array.isArray(value)) {
    if (isNum(check.len_min) && value.length < check.len_min) failures.push(`fewer than ${check.len_min} items`)
    if (isNum(check.len_max) && value.length > check.len_max) failures.push(`more than ${check.len_max} items`)
    if (check.each) {
      let bad = 0
      let warned = false
      value.forEach((item) => {
        const o = runCheck(item, check.each as Check, unit)
        if (o.failures.length) bad++
        if (o.warn) warned = true
        if (o.margin !== null) margin = minMargin(margin, o.margin)
      })
      if (bad) failures.push(`${bad} of ${value.length} items fail ${describeCheck(check.each, unit)}`)
      else if (warned) warn = true
    }
  }
  return { failures, warn, margin, limit: describeCheck(check, unit) }
}

function severityVerdict(severity: FieldSpec['severity'], outcome: CheckOutcome): Verdict {
  if (outcome.failures.length) {
    if (severity === 'warn') return 'warn'
    if (severity === 'info') return 'pass'
    return 'fail'
  }
  if (outcome.warn) return severity === 'info' ? 'pass' : 'warn'
  return 'pass'
}

// Verifies one field value against its spec field.
export function verifyField(value: unknown, field: FieldSpec): FieldResult | null {
  const limit = describeCheck(field.check, field.unit) || undefined
  if (value === undefined || value === null) {
    return field.required ? { value: null, verdict: 'missing', limit, margin: null, message: 'Required field is missing.' } : null
  }
  if (!valueMatchesType(value, field.type, field.values)) {
    const expected = field.type === 'enum' ? `one of ${JSON.stringify(field.values)}` : field.type
    return { value, verdict: 'invalid', limit, margin: null, message: `Expected ${expected}.` }
  }
  if (field.type === 'array' && field.check?.each) {
    const nonNumeric = (value as unknown[]).some((v) => !isNum(v))
    if (nonNumeric) return { value, verdict: 'invalid', limit, margin: null, message: 'Expected an array of numbers.' }
  }
  if (!field.check) return { value, verdict: 'pass', margin: null }
  const outcome = runCheck(value, field.check, field.unit)
  const result: FieldResult = {
    value,
    verdict: severityVerdict(field.severity, outcome),
    limit,
    margin: outcome.margin,
  }
  if (outcome.failures.length) result.message = outcome.failures.join('; ')
  else if (outcome.warn) result.message = 'Inside the warning band.'
  return result
}

// Verifies a document against its spec (or reports no_spec when there is none).
export function verifyDoc(doc: EvDoc, spec: SpecConfig | null | undefined, noSpecMessage?: string): Verification {
  const results = isPlainObject(doc.results) ? doc.results : {}
  if (!spec) {
    return {
      verdict: 'no_spec',
      fields: {},
      unexpected_fields: [],
      message: noSpecMessage ?? `There is no spec file for "${doc.spec_name ?? ''}". Add specs/${doc.spec_name ?? '<spec_name>'}.json.`,
    }
  }
  const { fields, override } = effectiveFields(spec, doc)
  const out: Record<string, FieldResult> = {}
  for (const [name, field] of Object.entries(fields)) {
    const r = verifyField(results[name], field)
    if (r) out[name] = r
  }
  const unexpected = Object.keys(results).filter((k) => !(k in fields))
  const verdict = worstVerdict(Object.values(out).map((r) => r.verdict))
  const v: Verification = { verdict, spec_version: spec.version, fields: out, unexpected_fields: unexpected }
  if (override !== undefined) v.override = override
  if (!isPlainObject(doc.results)) v.message = 'The document has no "results" object.'
  return v
}
