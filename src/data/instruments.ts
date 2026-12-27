// Instruments of the bench behind the framework API (GET /station/instruments). The browser hits /framework/*, which the Vite dev server proxies
// to FRAMEWORK_URL (see vite.config.ts).
export interface Instrument {
  label: string
  // Server-side InstrumentType, e.g. POWER, DMM, SCOPE, THERMAL.
  type: string
  model?: string
  address?: string
  virtual?: boolean
  voltage?: number
  connected?: boolean // false = offline; missing counts as connected
  active?: boolean // power/output is activated
  // Live readings, shown in the station panel when the server reports them.
  measured_voltage?: number // V: DMM and power supply
  measured_current?: number // A: power supply
  temperature?: number // °C: thermal unit
  setpoint?: number // °C: thermal unit
  sensor?: 'junction' | 'ambient' // thermal unit: which sensor is read
}

function parseInstrument(value: unknown, index: number): Instrument {
  const fail = (reason: string): never => {
    throw new Error(`Instrument #${index + 1}: ${reason}`)
  }
  if (typeof value !== 'object' || value === null) return fail('must be an object.')
  const item = value as Record<string, unknown>

  for (const field of ['label', 'type']) {
    if (typeof item[field] !== 'string' || item[field] === '') fail(`"${field}" must be a non-empty string.`)
  }
  for (const field of ['model', 'address']) {
    if (item[field] != null && typeof item[field] !== 'string') fail(`"${field}" must be a string.`)
  }
  if (item.virtual != null && typeof item.virtual !== 'boolean') fail('"virtual" must be true or false.')
  if (item.voltage != null && typeof item.voltage !== 'number') fail('"voltage" must be a number.')
  return value as Instrument
}

// The API has no station parameter: it returns the instruments of the server's own bench.
export async function fetchInstruments(signal?: AbortSignal): Promise<Instrument[]> {
  const res = await fetch('/framework/station/instruments', { cache: 'no-store', signal })
  const text = await res.text()
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    // The proxy answers with an empty 5xx when the server cannot be reached.
    throw new Error(res.ok ? 'The server did not return JSON.' : `HTTP ${res.status}. Is the framework server running?`)
  }
  if (!res.ok) {
    const detail = body && typeof body === 'object' && 'detail' in body ? String(body.detail) : ''
    throw new Error(detail || `HTTP ${res.status}`)
  }
  if (!Array.isArray(body)) throw new Error('The server did not return a list of instruments.')
  return body.map(parseInstrument)
}
