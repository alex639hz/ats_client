// Browser-side calls to the EV API (/api/ev/*).

import type { DataSource, EvQuery } from './query.ts'
import type { ReportData, SpecInfo } from './types.ts'

export interface CheckResult {
  source: string
  count: number
  limit: number
  filter_preview: string
  spec_names: { spec_name: string; count: number; has_spec: boolean; spec_errors: number }[]
  // The first matching documents (sorted by start_time), each as a raw JSON string.
  records: string[]
}

export interface FieldsResult {
  source: string
  common: string[]
  results: string[]
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new Error('Cannot reach the app server. Make sure "npm run dev" is running, then try again.')
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string }
  if (!res.ok) throw new Error(body.error ?? `The server answered ${res.status}. Try again.`)
  return body as T
}

const post = (query: EvQuery) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ query }),
})

export const evApi = {
  specs: () => call<{ dir: string; specs: SpecInfo[] }>('/api/ev/specs'),
  fields: (source: DataSource) => call<FieldsResult>(`/api/ev/fields?source=${source}`),
  values: (source: DataSource, field: string, q: string) =>
    call<{ values: string[]; more: boolean }>(
      `/api/ev/values?source=${source}&field=${encodeURIComponent(field)}&q=${encodeURIComponent(q)}`,
    ),
  check: (query: EvQuery) => call<CheckResult>('/api/ev/check', post(query)),
  report: (query: EvQuery) => call<ReportData>('/api/ev/report', post(query)),
}
