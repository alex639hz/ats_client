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

// Simulated run: about 85% pass, 12% fail, 3% error, with a duration of 5 to 120 seconds.
// Replace with results from the test framework when execution is connected.
export function simulateExecution(targets: ValidationItem[], startId: number, now: Date): ExecutedTest[] {
  return targets.map((item, index) => {
    const roll = Math.random()
    const status: ExecutionStatus = roll < 0.85 ? 'pass' : roll < 0.97 ? 'fail' : 'error'
    return {
      id: startId + index,
      station: item.station,
      test: item.test,
      port: item.port,
      lane: item.lane,
      corner: item.corner,
      status,
      durationS: 5 + Math.floor(Math.random() * 116),
      finishedAt: now.toISOString(),
    }
  })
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
