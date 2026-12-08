import assert from 'node:assert/strict'
import { test } from 'node:test'
import { makeDemoDocs } from '../src/ev/demoData.ts'
import { matchFilter } from '../src/ev/match.ts'
import { checkQuery, decodeQuery, encodeQuery, filterPreview, toMongoFilter, type EvQuery } from '../src/ev/query.ts'

const base: EvQuery = { source: 'demo', project: 'Project A', phase: 'A0', date: null, rows: [] }

test('context only', () => {
  assert.deepEqual(toMongoFilter({ ...base, project: '', phase: '' }), {})
  assert.deepEqual(toMongoFilter({ ...base, phase: '' }), { project: 'Project A' })
  const f = toMongoFilter({ ...base, date: { from: '2026-12-08', to: '' } }) as { $and: Record<string, { $gte: Date; $lt: Date }>[] }
  assert.equal(f.$and[2].start_time.$gte.toISOString(), '2026-12-08T00:00:00.000Z')
  assert.equal(f.$and[2].start_time.$lt.toISOString(), '2026-12-09T00:00:00.000Z')
  // dates in either order
  const g = toMongoFilter({ ...base, date: { from: '2026-12-08', to: '2026-12-01' } }) as typeof f
  assert.equal(g.$and[2].start_time.$gte.toISOString(), '2026-12-01T00:00:00.000Z')
})

test('rows -> conditions', () => {
  const f = toMongoFilter({
    ...base,
    project: '',
    phase: '',
    rows: [
      { op: 'EQ', field: 'port', value: '3' },
      { op: 'GTE', field: 'results.eye_height_mv', value: '15' },
      { op: 'IN', field: 'skew', value: 'SS, FF' },
      { op: 'EXISTS', field: 'thermal', value: '' },
      { op: 'MATCHES', field: 'test_name', value: '/^rx_/' },
      { op: 'NE', field: 'operator', value: 'dana' },
      { op: 'GT', field: 'start_time', value: '2026-12-01' },
    ],
  }) as { $and: Record<string, unknown>[] }
  assert.deepEqual(f.$and[0], { port: { $in: ['3', 3] } })
  assert.deepEqual(f.$and[1], { 'results.eye_height_mv': { $gte: 15 } })
  assert.deepEqual(f.$and[2], { skew: { $in: ['SS', 'FF'] } })
  assert.deepEqual(f.$and[3], { thermal: { $exists: true } })
  assert.deepEqual(f.$and[4], { test_name: { $regex: '^rx_', $options: '' } })
  assert.deepEqual(f.$and[5], { operator: { $nin: ['dana'] } })
  assert.ok((f.$and[6].start_time as { $gt: Date }).$gt instanceof Date)
  assert.match(filterPreview(f), /ISODate\("2026-12-01T00:00:00.000Z"\)/)
})

test('checkQuery rejects bad field names, empty values and bad regex', () => {
  const errs = checkQuery({
    ...base,
    rows: [
      { op: 'EQ', field: '$where', value: '1' },
      { op: 'EQ', field: 'port', value: ' ' },
      { op: 'MATCHES', field: 'test_name', value: '(' },
      { op: 'EXISTS', field: 'thermal', value: '' },
    ],
  })
  assert.equal(errs.length, 3)
  assert.match(errs[0], /not a valid field name/)
  assert.deepEqual(checkQuery(base), [])
})

test('encode / decode round trip', () => {
  const q: EvQuery = { ...base, date: { from: '2026-12-01', to: '2026-12-08' }, rows: [{ op: 'MATCHES', field: 'test_name', value: 'rx/ä' }] }
  assert.deepEqual(decodeQuery(encodeQuery(q)), q)
  assert.equal(decodeQuery('not base64 json!'), null)
})

test('in-memory matcher agrees with the generated filters', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  const docs = makeDemoDocs(['Project A', 'Project B'], ['A0', 'A1'], now)
  const run = (q: EvQuery) => docs.filter((d) => matchFilter(d, toMongoFilter(q)))
  const all = run({ ...base, project: '', phase: '' })
  assert.equal(all.length, docs.length)
  const a0 = run(base)
  assert.ok(a0.length > 0 && a0.every((d) => d.project === 'Project A' && d.phase === 'A0'))
  const today = run({ ...base, date: { from: '2026-12-08', to: '' } })
  assert.ok(today.length > 0 && today.length < a0.length)
  assert.ok(today.every((d) => (d.start_time as Date).toISOString().startsWith('2026-12-08')))
  const port3 = run({ ...base, rows: [{ op: 'EQ', field: 'port', value: '3' }] })
  assert.ok(port3.length > 0 && port3.every((d) => d.port === 3))
  const hot = run({ ...base, rows: [{ op: 'GTE', field: 'thermal.t_junction', value: '100' }] })
  assert.ok(hot.every((d) => (d.thermal?.t_junction ?? 0) >= 100))
  // dotted path into an array (power[].voltage)
  const v105 = run({ ...base, rows: [{ op: 'EQ', field: 'power.voltage', value: '1.05' }] })
  assert.ok(v105.length > 0 && v105.every((d) => d.power?.some((p) => p.voltage === 1.05)))
  const rx = run({ ...base, rows: [{ op: 'MATCHES', field: 'test_name', value: 'RX_' }] })
  assert.ok(rx.length > 0 && rx.every((d) => d.test_name === 'rx_lane_margin'))
  const notPcie = run({ ...base, rows: [{ op: 'NIN', field: 'spec_name', value: 'pcie_rx_margin' }] })
  assert.ok(notPcie.every((d) => d.spec_name !== 'pcie_rx_margin'))
  const noThermal = run({ ...base, rows: [{ op: 'EXISTS', field: 'nonexistent', value: 'false' }] })
  assert.equal(noThermal.length, a0.length)
})

test('demo data is deterministic', () => {
  const now = new Date('2026-12-08T12:00:00Z')
  assert.deepEqual(makeDemoDocs(undefined, undefined, now), makeDemoDocs(undefined, undefined, now))
})
