// Server-side report build against the demo source (no database needed).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildReport, loadSpecs } from '../server/evApi.ts'
import { makeDemoDocs } from '../src/ev/demoData.ts'
import type { EvQuery } from '../src/ev/query.ts'

const q: EvQuery = { source: 'demo', project: 'Project A', phase: 'A0', date: null, rows: [] }

test('specs folder loads without problems', async () => {
  const specs = await loadSpecs()
  assert.deepEqual(
    specs.map((s) => [s.spec_name, s.errors.length]),
    [
      ['pcie_rx_margin', 0],
      ['usb_tx_eye', 0],
    ],
  )
})

test('demo report: every document once, all verdict kinds present', async () => {
  const report = await buildReport(q)
  assert.equal(report.rows.length, report.count)
  assert.equal(new Set(report.rows.map((r) => r._id)).size, report.count)
  assert.ok(report.rows.every((r) => r.project === 'Project A' && r.phase === 'A0'))
  const verdicts = new Set(report.rows.map((r) => r.verification.verdict))
  for (const v of ['pass', 'warn', 'fail', 'no_spec']) assert.ok(verdicts.has(v as never), `expected a ${v} document`)
  const ddr = report.rows.find((r) => r.spec_name === 'ddr_write_leveling')!
  assert.match(ddr.verification.message ?? '', /specs\/ddr_write_leveling\.json/)
  assert.equal(report.rows.find((r) => r.spec_name === 'pcie_rx_margin')!.verification.spec_version, '1.2.0')
})

test('a source that returns fewer documents than it counted stops the build', async () => {
  const docs = makeDemoDocs(['Project A'], ['A0']).slice(0, 10)
  const flaky = {
    label: 'flaky',
    count: async () => 11,
    find: async () => docs,
    specCounts: async () => [],
    distinct: async () => [],
    resultKeys: async () => ({ topLevel: [], results: {} }),
  }
  await assert.rejects(buildReport(q, flaky), /data changed while the report was read/)
})
