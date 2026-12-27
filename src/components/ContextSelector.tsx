import { useEffect } from 'react'
import { PHASES, type DateRange } from '../data/dbQuery'
import { useStationsList } from '../data/stations'

interface ContextSelectorProps {
  project: string
  phase: string
  date: DateRange
  onProjectChange: (project: string) => void
  onPhaseChange: (phase: string) => void
  onDateChange: (date: DateRange) => void
}

// Project / phase / date pickers. The selection is shared app-wide (e.g. by the DB query).
export default function ContextSelector({
  project,
  phase,
  date,
  onProjectChange,
  onPhaseChange,
  onDateChange,
}: ContextSelectorProps) {
  const { projects } = useStationsList()
  // Nothing chosen yet (the list was still loading): take the first project.
  useEffect(() => {
    if (project === '' && projects.length > 0) onProjectChange(projects[0])
  }, [project, projects, onProjectChange])
  return (
    <div className="context-selector">
      <select
        className="select context-input"
        title="Project"
        aria-label="Project"
        value={project}
        onChange={(e) => onProjectChange(e.target.value)}
      >
        {projects.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <select
        className="select context-input"
        title="Phase"
        aria-label="Phase"
        value={phase}
        onChange={(e) => onPhaseChange(e.target.value)}
      >
        {PHASES.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>
      <div className="context-field">
        <input
          type="date"
          className="input context-input"
          title="From date"
          aria-label="From date"
          value={date.from}
          required
          onChange={(e) => onDateChange({ ...date, from: e.target.value })}
        />
        <span aria-hidden="true">–</span>
        <input
          type="date"
          className="input context-input"
          title="To date (optional)"
          aria-label="To date (optional)"
          value={date.to}
          min={date.from || undefined}
          onChange={(e) => onDateChange({ ...date, to: e.target.value })}
        />
      </div>
    </div>
  )
}
