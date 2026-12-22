import { type View } from '../data/reports'

interface SidebarProps {
  active: View
  onSelect: (view: View) => void
}

export default function Sidebar({ active, onSelect }: SidebarProps) {
  return (
    <aside className="sidebar">
      <div className="sidebar-title">Station</div>
      <nav className="sidebar-nav">
        <button
          type="button"
          className={`sidebar-item${active === 'station-overview' ? ' active' : ''}`}
          aria-current={active === 'station-overview' ? 'page' : undefined}
          onClick={() => onSelect('station-overview')}
        >
          Overview
        </button>
        <button
          type="button"
          className={`sidebar-item${active === 'station-panel' ? ' active' : ''}`}
          aria-current={active === 'station-panel' ? 'page' : undefined}
          onClick={() => onSelect('station-panel')}
        >
          Station panel
        </button>
        <button
          type="button"
          className={`sidebar-item${active === 'station-setup' ? ' active' : ''}`}
          aria-current={active === 'station-setup' ? 'page' : undefined}
          onClick={() => onSelect('station-setup')}
        >
          Setup
        </button>
      </nav>

      <div className="sidebar-title sidebar-section">EV report</div>
      <nav className="sidebar-nav">
        {(
          [
            ['ev-query', '1. Query'],
            ['ev-specs', '2. Spec configs'],
            ['ev-report', '3. Report'],
          ] as [View, string][]
        ).map(([view, label]) => (
          <button
            key={view}
            type="button"
            className={`sidebar-item${active === view ? ' active' : ''}`}
            aria-current={active === view ? 'page' : undefined}
            onClick={() => onSelect(view)}
          >
            {label}
          </button>
        ))}
      </nav>

      <div className="sidebar-title sidebar-section">Data</div>
      <nav className="sidebar-nav">
        <button
          type="button"
          className={`sidebar-item${active === 'records' ? ' active' : ''}`}
          aria-current={active === 'records' ? 'page' : undefined}
          onClick={() => onSelect('records')}
        >
          Records (CSV)
        </button>
      </nav>

      <div className="sidebar-title sidebar-section">Validation</div>
      <nav className="sidebar-nav">
        <button
          type="button"
          className={`sidebar-item${active === 'validation' ? ' active' : ''}`}
          aria-current={active === 'validation' ? 'page' : undefined}
          onClick={() => onSelect('validation')}
        >
          Test list
        </button>
      </nav>
    </aside>
  )
}
