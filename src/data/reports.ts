export type ReportKey = 'overview'

// Everything the main panel can show: a report, or the CSV records view.
export type View =
  | ReportKey
  | 'db-query'
  | 'records'
  | 'station-overview'
  | 'station-panel'
  | 'station-setup'
  | 'ev-query'
  | 'ev-specs'
  | 'ev-report'
  | 'validation'

export interface Stat {
  label: string
  value: string
}

export interface ReportDefinition {
  key: ReportKey
  label: string
  title: string
  description?: string
  stats: Stat[]
  columns: string[]
  rows: string[][]
}

// Sample data. Replace with real data from your API later.
export const reports: ReportDefinition[] = [
  {
    key: 'overview',
    label: 'Overview',
    title: 'Report overview',
    // description: 'Summary of open roles and hiring activity this month.',
    stats: [
      { label: 'Open positions', value: '12' },
      { label: 'Active candidates', value: '148' },
      { label: 'Interviews this week', value: '23' },
      { label: 'Offers out', value: '5' },
    ],
    columns: ['Month', 'Applications', 'Interviews', 'Hires'],
    rows: [
      ['June', '210', '64', '4'],
      ['July', '185', '58', '6'],
      ['August', '242', '81', '7'],
    ],
  },
]
