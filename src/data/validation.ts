// Options and list model for the Validation view.
// Demo data for now: loadValidationOptions() is the single place to replace with real
// sources (stations from the runtime / station config, tests and corners from the DB).

// A station defines which project, board and DUT its tests run on.
export interface Station {
  id: string
  project: string
  board: string
  dut: string
}

// A silicon validation test.
export interface ValidationTest {
  id: string
  name: string
}

// A named temperature-voltage preset.
export interface Corner {
  name: string
  voltage: number // V
  temperature: number // °C
}

export interface ValidationOptions {
  stations: Station[]
  tests: ValidationTest[]
  ports: string[]
  lanes: string[]
  corners: Corner[]
}

// One test in the list: a single port, lane and corner. null = that dimension was not selected.
// Station details are looked up from the station id when shown.
export interface ValidationItem {
  id: number
  station: string
  test: string
  port: string | null
  lane: string | null
  corner: string | null
}

export type ExecutionStatus = 'pass' | 'fail' | 'error'

// One finished run of a list item. The test details are copied so the result stays readable
// even if the list is changed afterwards.
export interface ExecutedTest {
  id: number
  station: string
  test: string
  port: string | null
  lane: string | null
  corner: string | null
  status: ExecutionStatus
  durationS: number
  finishedAt: string // ISO time
}

// Everything the Validation view shows. Kept in App so it survives switching views.
export interface ValidationState {
  station: string
  test: string
  ports: string[]
  lanes: string[]
  corners: string[]
  items: ValidationItem[]
  results: ExecutedTest[]
}

export const EMPTY_VALIDATION: ValidationState = {
  station: '',
  test: '',
  ports: [],
  lanes: [],
  corners: [],
  items: [],
  results: [],
}

// One test as sent to the server. Station and corner details are resolved here so the
// server gets everything it needs to run the test without another lookup.
export interface TestRequest {
  station: string
  project: string | null
  board: string | null
  dut: string | null
  test: string
  test_name: string
  port: string | null
  lane: string | null
  corner: Corner | null
}

// Builds the test objects for the given list items, in list order.
export function buildTestRequests(items: ValidationItem[], options: ValidationOptions): TestRequest[] {
  return items.map((item) => {
    const station = options.stations.find((s) => s.id === item.station)
    const test = options.tests.find((t) => t.id === item.test)
    const corner = item.corner === null ? null : (options.corners.find((c) => c.name === item.corner) ?? null)
    return {
      station: item.station,
      project: station?.project ?? null,
      board: station?.board ?? null,
      dut: station?.dut ?? null,
      test: item.test,
      test_name: test?.name ?? item.test,
      port: item.port,
      lane: item.lane,
      corner,
    }
  })
}

// Sends the tests to the server with POST /station/load_tests (ats_server: station_api.py),
// which saves them to configs/new_tests.json. The browser hits
// /framework/*, which the Vite dev server proxies to FRAMEWORK_URL (see vite.config.ts).
// Returns the server's response body (parsed JSON, or raw text when it is not JSON).
export async function loadTestsOnStation(tests: TestRequest[]): Promise<unknown> {
  let res: Response
  try {
    res = await fetch('/framework/station/load_tests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(tests),
    })
  } catch {
    throw new Error('Could not reach the server. Is the framework server running?')
  }
  const text = await res.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // non-JSON response; keep raw text
  }
  if (!res.ok) {
    const raw = body && typeof body === 'object' && 'detail' in body ? (body as { detail: unknown }).detail : text
    const detail = typeof raw === 'string' ? raw : JSON.stringify(raw)
    throw new Error(detail || `HTTP ${res.status}. Is the framework server running?`)
  }
  return body
}

const DEMO_OPTIONS: ValidationOptions = {
  stations: [
    { id: 'station-01', project: 'Project A', board: 'BRD-A0-01', dut: 'DUT-A-001' },
    { id: 'station-02', project: 'Project A', board: 'BRD-A0-02', dut: 'DUT-A-002' },
    { id: 'station-03', project: 'Project B', board: 'BRD-B1-01', dut: 'DUT-B-001' },
  ],
  tests: [
    { id: 'pcie_rx_margin', name: 'PCIe RX margin' },
    { id: 'usb_tx_eye', name: 'USB TX eye' },
    { id: 'ddr_training', name: 'DDR training' },
    { id: 'clock_jitter', name: 'Clock jitter' },
  ],
  ports: ['port0', 'port1', 'port2', 'port3'],
  lanes: ['lane0', 'lane1', 'lane2', 'lane3', 'lane4', 'lane5', 'lane6', 'lane7'],
  corners: [
    { name: 'corner1', voltage: 0.9, temperature: 25 },
    { name: 'corner2', voltage: 0.95, temperature: 85 },
    { name: 'corner3', voltage: 1.0, temperature: 105 },
    { name: 'corner4', voltage: 0.85, temperature: -40 },
  ],
}

// Resolves the options the selectors are filled from. Demo data for now.
export function loadValidationOptions(): Promise<ValidationOptions> {
  return Promise.resolve(DEMO_OPTIONS)
}

// Next id for a new row (one more than the largest in use).
export function nextItemId(rows: { id: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
}
