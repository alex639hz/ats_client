import config from '../config.json'

// Options for the station setup selectors. Read from config.json for now.
export const BOARD_TYPES: string[] = config.station.boardTypes
export const UNIT_TYPES: string[] = config.station.unitTypes

// Instrument types a station can hold, each with the models it can be.
export interface InstrumentTypeOption {
  type: string
  label: string
  models: string[]
}
export const INSTRUMENT_TYPES: InstrumentTypeOption[] = config.station.instrumentTypes

// How many instruments of each type a station must have.
export const INSTRUMENT_RULES: { type: string; min: number; max: number }[] = [
  { type: 'power_supply', min: 2, max: 2 },
  { type: 'dmm', min: 1, max: 1 },
  { type: 'thermal', min: 0, max: 1 },
]

export function instrumentTypeLabel(type: string): string {
  return INSTRUMENT_TYPES.find((t) => t.type === type)?.label ?? type
}

export function modelsFor(type: string): string[] {
  return INSTRUMENT_TYPES.find((t) => t.type === type)?.models ?? []
}

// One instrument on the station's bench.
export interface StationInstrument {
  id: string
  type: string
  model: string
  // VISA resource string, e.g. TCPIP0::192.168.10.101::inst0::INSTR.
  address: string
  name: string
  serial: string
}

export function newInstrument(type: string): StationInstrument {
  return {
    id: crypto.randomUUID(),
    type,
    model: modelsFor(type)[0] ?? '',
    address: '',
    name: '',
    serial: '',
  }
}

// The instruments every station starts with: the required minimum of each type.
export function defaultInstruments(): StationInstrument[] {
  return INSTRUMENT_RULES.flatMap((r) => Array.from({ length: r.min }, () => newInstrument(r.type)))
}

// Problems with the instrument list, empty when it meets INSTRUMENT_RULES.
export function instrumentProblems(instruments: StationInstrument[]): string[] {
  const problems: string[] = []
  for (const { type, min, max } of INSTRUMENT_RULES) {
    const count = instruments.filter((i) => i.type === type).length
    const label = instrumentTypeLabel(type).toLowerCase()
    if (count < min || count > max) {
      const want = min === max ? `exactly ${min}` : min === 0 ? `at most ${max}` : `${min} to ${max}`
      problems.push(`Needs ${want} ${label}${max > 1 ? 's' : ''} (has ${count}).`)
    }
  }
  return problems
}

// What a station is set up to test, and the instruments it tests with.
export interface StationSetup {
  project: string
  phase: string
  boardType: string
  unitType: string
  instruments: StationInstrument[]
}

const STORAGE_KEY = 'ats.stationSetup'

// Saved setups keyed by station id.
type SetupMap = Record<string, StationSetup>

function readAll(): SetupMap {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return raw && typeof raw === 'object' ? (raw as SetupMap) : {}
  } catch {
    return {}
  }
}

export function loadStationSetup(stationId: string): StationSetup | null {
  const setup = readAll()[stationId]
  if (!setup) return null
  // Setups saved before instruments existed get the default list.
  return Array.isArray(setup.instruments) ? setup : { ...setup, instruments: defaultInstruments() }
}

export function saveStationSetup(stationId: string, setup: StationSetup): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [stationId]: setup }))
}
