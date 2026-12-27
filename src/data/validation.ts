import { getProject, getStationId, type RuntimeRecord } from './runtime.ts'
import { stationRequest } from './stationHttp.ts'
import { stationIdsOf } from './stations.ts'

// Options and list model for the Validation view.
// Stations come from the fetched station list (stationsFromRuntime()). The rest is demo data for
// now: loadValidationOptions() is the single place to replace with real sources (tests and
// corners from the DB).

// A station defines which project, board and DUT its tests run on.
// null = the station's runtime record does not name it.
export interface Station {
  id: string
  project: string | null
  board: string | null
  dut: string | null
}

// The selectable stations, one per station id. Records come newest first, so a station's details
// are those of its latest record. Board and DUT are station.project.board and .unit.
export function stationsFromRuntime(records: RuntimeRecord[]): Station[] {
  return stationIdsOf(records).map((id) => {
    const record = records.find((r) => getStationId(r) === id)!
    const project = record.station?.project as { board?: unknown; unit?: unknown } | null | undefined
    const text = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null)
    return { id, project: text(getProject(record)), board: text(project?.board), dut: text(project?.unit) }
  })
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

// The station's answer to load_tests: how many tests it saved, and the file it wrote.
export interface LoadTestsResult {
  saved: number
  path: string
}

function isLoadTestsResult(body: unknown): body is LoadTestsResult {
  if (!body || typeof body !== 'object') return false
  const { saved, path } = body as Record<string, unknown>
  return typeof saved === 'number' && typeof path === 'string'
}

// Saves the test suite on the station with POST /station/load_tests (ats_station: api_config.py),
// which writes it to configs/testers.json. Each call replaces the whole suite; the station runs
// it later with POST /station/start-validate (startValidation() in framework.ts).
// Every "test" must be the name of a tester module on the station (its file name without .py).
// The station does not check the content here, so a successful save does not mean the suite can
// run: start-validate reports unknown testers. An empty list is refused here, since it would
// erase the saved suite.
export async function loadTestsOnStation(tests: TestRequest[]): Promise<LoadTestsResult> {
  if (tests.length === 0) {
    throw new Error('There are no tests to send. Sending an empty list would erase the tests saved on the station.')
  }
  const missing = tests.findIndex((t) => typeof t.test !== 'string' || t.test === '')
  if (missing !== -1) {
    throw new Error(`Test #${missing + 1} has no test id.`)
  }
  const body = await stationRequest('/framework/station/load_tests', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(tests),
  })
  if (!isLoadTestsResult(body)) {
    throw new Error('The server did not confirm the save (unexpected response).')
  }
  return body
}

const DEMO_OPTIONS: Omit<ValidationOptions, 'stations'> = {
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

// Resolves the options the other selectors are filled from. Demo data for now.
export function loadValidationOptions(): Promise<Omit<ValidationOptions, 'stations'>> {
  return Promise.resolve(DEMO_OPTIONS)
}

// Next id for a new row (one more than the largest in use).
export function nextItemId(rows: { id: number }[]): number {
  return rows.reduce((max, row) => Math.max(max, row.id), 0) + 1
}
