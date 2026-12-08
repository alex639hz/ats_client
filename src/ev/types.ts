// Shared types for the EV report: test documents, spec configs and verification results.
// Pure TypeScript (no DOM, no Node APIs), used by the server, the UI and the tests.

import type { EvQuery } from './query.ts'

export type FieldType = 'number' | 'int' | 'bool' | 'string' | 'enum' | 'array'
export type Severity = 'fail' | 'warn' | 'info'

// The checks a spec field can carry. A fixed set; see validateSpec() for which apply to which type.
export interface Check {
  min?: number
  max?: number
  min_excl?: number
  max_excl?: number
  warn_min?: number
  warn_max?: number
  nominal?: number
  tol?: number
  tol_pct?: number
  equals?: unknown
  in?: unknown[]
  regex?: string
  len_min?: number
  len_max?: number
  each?: Check
}

export interface FieldDisplay {
  scale?: 'linear' | 'log'
  chart?: string
  label?: string
}

export interface FieldSpec {
  type: FieldType
  unit?: string
  required?: boolean
  severity?: Severity
  description?: string
  values?: (string | number)[]
  check?: Check
  display?: FieldDisplay
}

// A condition in an override's "when": a literal (equals) or an operator object.
export type ConditionOps = { eq?: unknown; ne?: unknown; gt?: number; gte?: number; lt?: number; lte?: number; in?: unknown[] }
export type Condition = string | number | boolean | null | ConditionOps

export interface SpecOverride {
  when: Record<string, Condition>
  fields: Record<string, Partial<Omit<FieldSpec, 'type'>>>
}

export interface SpecConfig {
  $schema?: string
  spec_name: string
  version: string
  description?: string
  key?: string[]
  fields: Record<string, FieldSpec>
  overrides?: SpecOverride[]
}

export type Verdict = 'pass' | 'warn' | 'fail' | 'missing' | 'invalid'
export type DocVerdict = Verdict | 'no_spec'

export interface FieldResult {
  value: unknown
  verdict: Verdict
  limit?: string
  margin?: number | null
  message?: string
}

export interface Verification {
  verdict: DocVerdict
  spec_version?: string
  fields: Record<string, FieldResult>
  unexpected_fields: string[]
  // Index of the override rule that applied, if any.
  override?: number
  message?: string
}

// One test document as written by the automation system. Only the common fields are typed.
export interface EvDoc {
  _id?: unknown
  project?: string
  phase?: string
  spec_name?: string
  test_name?: string
  operator?: string
  port?: string | number
  lane?: string | number
  skew?: string
  session_id?: string
  start_time?: string | Date
  duration?: number
  thermal?: { t_ambient?: number; t_junction?: number } | null
  power?: { voltage?: number; amper?: number; is_svr?: boolean }[]
  svr?: Record<string, unknown>
  ult?: Record<string, unknown>
  results?: Record<string, unknown>
  [key: string]: unknown
}

// A document plus its verification, as returned by the report endpoint.
export interface ReportRow extends EvDoc {
  _id: string
  verification: Verification
}

export interface SpecInfo {
  file: string
  spec_name: string
  version: string
  description?: string
  spec: SpecConfig | null
  errors: string[]
}

export interface ReportData {
  version: string
  generated_at: string
  query: EvQuery
  filter_preview: string
  count: number
  specs: SpecInfo[]
  rows: ReportRow[]
}
