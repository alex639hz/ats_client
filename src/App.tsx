import { useState } from 'react'
import Header from './components/Header'
import ContextSelector from './components/ContextSelector'
import Sidebar from './components/Sidebar'
import ReportPanel from './components/ReportPanel'
import RecordsPanel from './components/RecordsPanel'
import DbQueryPanel from './components/DbQueryPanel'
import SignInPage from './components/SignInPage'
import StationOverview from './components/StationOverview'
import StationPanel from './components/StationPanel'
import StationSetupPanel from './components/StationSetupPanel'
import ValidationPanel from './components/ValidationPanel'
import { EMPTY_VALIDATION, type ValidationState } from './data/validation'
import EvQueryPanel, { type QueryDraft } from './components/ev/EvQueryPanel'
import EvSpecsPanel from './components/ev/EvSpecsPanel'
import EvReportPanel from './components/ev/EvReportPanel'
import { type View } from './data/reports'
import { PHASES, PROJECTS, today, type DateRange } from './data/dbQuery'
import { decodeQuery, encodeQuery, type EvQuery } from './ev/query'
import { type User } from './data/users'
import './App.css'
import './components/ev/ev.css'

// A link like  #report=<encoded query>  opens that report.
function queryFromHash(): EvQuery | null {
  const m = /[#&]report=([^&]+)/.exec(window.location.hash)
  return m ? decodeQuery(m[1]) : null
}

function App() {
  const [linked] = useState(queryFromHash)
  const [user, setUser] = useState<User | null>(null)
  const [activeView, setActiveView] = useState<View>(linked ? 'ev-report' : 'overview')
  const [project, setProject] = useState(linked?.project ?? PROJECTS[0] ?? '')
  const [phase, setPhase] = useState(linked?.phase ?? PHASES[0] ?? '')
  const [date, setDate] = useState<DateRange>(() => (linked?.date ? { ...linked.date } : { from: today(), to: '' }))
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null)
  const [evDraft, setEvDraft] = useState<QueryDraft>(() => ({
    source: linked?.source ?? 'db',
    anyDate: linked ? !linked.date : false,
    rows: linked?.rows ?? [],
  }))
  const [evRequest, setEvRequest] = useState<EvQuery | null>(linked)
  const [validation, setValidation] = useState<ValidationState>(EMPTY_VALIDATION)

  function buildEvReport(q: EvQuery) {
    setEvRequest({ ...q, rows: q.rows.map((r) => ({ ...r })) })
    window.history.replaceState(null, '', `#report=${encodeQuery(q)}`)
    setActiveView('ev-report')
  }

  if (!user) {
    return <SignInPage onSignIn={setUser} />
  }

  function openStation(id: string) {
    setSelectedStationId(id)
    setActiveView('station-panel')
  }

  function renderMain() {
    switch (activeView) {
      case 'db-query':
        return <DbQueryPanel project={project} phase={phase} date={date} />
      case 'ev-query':
        return (
          <EvQueryPanel
            project={project}
            phase={phase}
            date={date}
            onProjectChange={setProject}
            onPhaseChange={setPhase}
            onDateChange={setDate}
            draft={evDraft}
            onDraftChange={setEvDraft}
            onBuild={buildEvReport}
          />
        )
      case 'ev-specs':
        return <EvSpecsPanel />
      case 'ev-report':
        return <EvReportPanel request={evRequest} onEditQuery={() => setActiveView('ev-query')} />
      case 'records':
        return <RecordsPanel />
      case 'station-overview':
        return <StationOverview onOpenStation={openStation} />
      case 'station-panel':
        return (
          <StationPanel
            stationId={selectedStationId}
            onSelectStation={setSelectedStationId}
          />
        )
      case 'station-setup':
        return <StationSetupPanel />
      case 'validation':
        return <ValidationPanel value={validation} onChange={setValidation} />
      default:
        return (
          <ReportPanel
            report={activeView}
            controls={
              activeView === 'overview' ? (
                <ContextSelector
                  project={project}
                  phase={phase}
                  date={date}
                  onProjectChange={setProject}
                  onPhaseChange={setPhase}
                  onDateChange={setDate}
                />
              ) : undefined
            }
          />
        )
    }
  }

  return (
    <div className="app">
      <Header user={user} onSignOut={() => setUser(null)} />
      <div className="layout">
        <Sidebar active={activeView} onSelect={setActiveView} />
        <main className="main">{renderMain()}</main>
      </div>
    </div>
  )
}

export default App
