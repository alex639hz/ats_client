import { useSyncExternalStore } from 'react'
import { PROJECTS } from './dbQuery'
import { fetchRuntimeRecords, getProject, getStationId, type RuntimeRecord } from './runtime'

// Global list of every document in the 'runtime' collection: the single source of truth for
// station data and all station selectors. Filled at startup (see main.tsx) by loadStations(),
// and replaced wholesale on every refresh. Treat it as read-only; components should use
// useStationsList() so they re-render when it changes.
export let stations_list: RuntimeRecord[] = []

// Global list of project names: the distinct projects named by the records in stations_list,
// sorted. Every project selector points to this one list. Until a record names a project it
// falls back to the projects in config.json.
export let projects_list: string[] = [...PROJECTS]

// Distinct, sorted, non-empty project names of the given records.
export function projectsOf(list: RuntimeRecord[]): string[] {
  return [...new Set(list.map(getProject).filter((p) => p !== ''))].sort()
}

// loaded: false = not loaded yet; loadError: a string = the last load failed.
let loaded = false
let loadError: string | null = null
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

// Fetches the runtime collection into stations_list. Returns the list; on failure keeps the
// previous list, records the error, and rethrows.
export async function loadStations(): Promise<RuntimeRecord[]> {
  try {
    stations_list = await fetchRuntimeRecords()
    const found = projectsOf(stations_list)
    const next = found.length > 0 ? found : [...PROJECTS]
    if (next.join('\n') !== projects_list.join('\n')) projects_list = next
    loaded = true
    loadError = null
  } catch (err) {
    loadError = err instanceof Error ? err.message : 'Could not load runtime records.'
    emit()
    throw err
  }
  emit()
  return stations_list
}

// Sorted unique station ids, for selectors. Sorted so the order does not change with heartbeats.
export function stationIdsOf(list: RuntimeRecord[]): string[] {
  return [...new Set(list.map(getStationId))].sort()
}

export interface StationsState {
  list: RuntimeRecord[]
  projects: string[]
  loaded: boolean
  error: string | null
}

let snapshot: StationsState = { list: stations_list, projects: projects_list, loaded, error: loadError }

function getSnapshot(): StationsState {
  if (snapshot.list !== stations_list || snapshot.projects !== projects_list || snapshot.loaded !== loaded || snapshot.error !== loadError) {
    snapshot = { list: stations_list, projects: projects_list, loaded, error: loadError }
  }
  return snapshot
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// React hook: the current stations_list plus load state.
export function useStationsList(): StationsState {
  return useSyncExternalStore(subscribe, getSnapshot)
}
