import config from '../config.json'

// Options for the station setup selectors. Read from config.json for now.
export const BOARD_TYPES: string[] = config.station.boardTypes
export const UNIT_TYPES: string[] = config.station.unitTypes

// What a station is set up to test.
export interface StationSetup {
  project: string
  phase: string
  boardType: string
  unitType: string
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
  return readAll()[stationId] ?? null
}

export function saveStationSetup(stationId: string, setup: StationSetup): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readAll(), [stationId]: setup }))
}
