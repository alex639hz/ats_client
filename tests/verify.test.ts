import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import type { FieldSpec, SpecConfig } from '../src/ev/types.ts'
import { describeCheck, effectiveFields, validateSpec, verifyDoc, verifyField, worstVerdict } from '../src/ev/verify.ts'
import { fieldStats, specLimits } from '../src/ev/stats.ts'

const num = (check: FieldSpec['check'], extra: Partial<FieldSpec> = {}): FieldSpec => ({ type: 'number', check, ...extra })

test('min / max inclusive, with margin', () => {
  assert.equal(verifyField(15, num({ min: 15 }))?.verdict, 'pass')
  assert.equal(verifyField(14.9, num({ min: 15 }))?.verdict, 'fail')
  assert.equal(verifyField(20, num({ max: 20 }))?.verdict, 'pass')
  const r = verifyField(13.2, num({ min: 15 }, { unit: 'mV' }))!
  assert.equal(r.verdict, 'fail')
  assert.ok(Math.abs((r.margin as number) + 1.8) < 1e-9)
  assert.equal(r.limit, '>= 15 mV')
  // margin is the distance to the nearest limit
  assert.equal(verifyField(12, num({ min: 10, max: 20 }))?.margin, 2)
})

test('exclusive limits', () => {
  assert.equal(verifyField(10, num({ min_excl: 10 }))?.verdict, 'fail')
  assert.equal(verifyField(10.001, num({ min_excl: 10 }))?.verdict, 'pass')
  assert.equal(verifyField(5, num({ max_excl: 5 }))?.verdict, 'fail')
})

test('warn band', () => {
  const f = num({ min: 0.3, warn_min: 0.35 })
  assert.equal(verifyField(0.36, f)?.verdict, 'pass')
  assert.equal(verifyField(0.33, f)?.verdict, 'warn')
  assert.equal(verifyField(0.29, f)?.verdict, 'fail')
  assert.equal(verifyField(2.2, num({ max: 2.5, warn_max: 2.1 }))?.verdict, 'warn')
})

test('nominal with tol and tol_pct', () => {
  const pct = num({ nominal: 100, tol_pct: 0.03 }, { unit: 'MHz' })
  assert.equal(verifyField(100.02, pct)?.verdict, 'pass')
  assert.equal(verifyField(100.04, pct)?.verdict, 'fail')
  assert.equal(describeCheck(pct.check, 'MHz'), '100 MHz ± 0.03%')
  const abs = num({ nominal: 35, tol: 8 })
  assert.equal(verifyField(43, abs)?.verdict, 'pass')
  assert.equal(verifyField(26.9, abs)?.verdict, 'fail')
  assert.ok(Math.abs((verifyField(30, abs)?.margin as number) - 3) < 1e-9)
})

test('equals, in, regex, bool, enum', () => {
  assert.equal(verifyField(true, { type: 'bool', check: { equals: true } })?.verdict, 'pass')
  assert.equal(verifyField(false, { type: 'bool', check: { equals: true } })?.verdict, 'fail')
  assert.equal(verifyField(-6, num({ in: [-3.5, -6] }))?.verdict, 'pass')
  assert.equal(verifyField(-4, num({ in: [-3.5, -6] }))?.verdict, 'fail')
  const re: FieldSpec = { type: 'string', check: { regex: '^\\d+\\.\\d+\\.\\d+$' } }
  assert.equal(verifyField('4.2.1', re)?.verdict, 'pass')
  assert.equal(verifyField('4.2.1-dev', re)?.verdict, 'fail')
  const en: FieldSpec = { type: 'enum', values: ['16GT', '32GT'], check: { equals: '32GT' } }
  assert.equal(verifyField('16GT', en)?.verdict, 'fail')
  assert.equal(verifyField('64GT', en)?.verdict, 'invalid')
})

test('arrays: length and each', () => {
  const f: FieldSpec = { type: 'array', check: { len_min: 4, each: { min: 370, max: 430 } } }
  assert.equal(verifyField([400, 401, 399, 402], f)?.verdict, 'pass')
  assert.equal(verifyField([400, 401, 399], f)?.verdict, 'fail')
  const bad = verifyField([400, 440, 399, 402], f)!
  assert.equal(bad.verdict, 'fail')
  assert.match(bad.message ?? '', /1 of 4 items/)
  assert.equal(bad.margin, -10)
  assert.equal(verifyField([400, 'x', 399, 402], f)?.verdict, 'invalid')
})

test('severity changes the verdict of a failed check', () => {
  const warn: FieldSpec = { type: 'string', severity: 'warn', check: { equals: 'a' } }
  assert.equal(verifyField('b', warn)?.verdict, 'warn')
  const info: FieldSpec = { type: 'string', severity: 'info', check: { equals: 'a' } }
  assert.equal(verifyField('b', info)?.verdict, 'pass')
})

test('missing and invalid', () => {
  assert.equal(verifyField(undefined, num({ min: 1 }, { required: true }))?.verdict, 'missing')
  assert.equal(verifyField(null, num({ min: 1 }, { required: true }))?.verdict, 'missing')
  assert.equal(verifyField(undefined, num({ min: 1 })), null)
  assert.equal(verifyField('13 mV', num({ min: 1 }))?.verdict, 'invalid')
  assert.equal(verifyField(1.5, { type: 'int' })?.verdict, 'invalid')
})

const spec: SpecConfig = {
  spec_name: 'demo',
  version: '1.0.0',
  fields: {
    eh: { type: 'number', unit: 'mV', required: true, check: { min: 15 } },
    ok: { type: 'bool', check: { equals: true } },
  },
  overrides: [{ when: { skew: 'SS', 'thermal.t_junction': { gte: 105 } }, fields: { eh: { check: { min: 12 } } } }],
}

test('overrides: first matching rule replaces the check', () => {
  const hot = { skew: 'SS', thermal: { t_junction: 110 }, results: { eh: 13 } }
  const cold = { skew: 'SS', thermal: { t_junction: 25 }, results: { eh: 13 } }
  assert.equal(effectiveFields(spec, hot).override, 0)
  assert.equal(effectiveFields(spec, hot).fields.eh.type, 'number')
  assert.equal(verifyDoc(hot, spec).verdict, 'pass')
  assert.equal(verifyDoc(hot, spec).override, 0)
  assert.equal(verifyDoc(cold, spec).verdict, 'fail')
  assert.equal(verifyDoc(cold, spec).override, undefined)
})

test('document verdict, unexpected fields, no_spec', () => {
  const v = verifyDoc({ results: { eh: 20, ok: false, extra: 1 } }, spec)
  assert.equal(v.verdict, 'fail')
  assert.equal(v.spec_version, '1.0.0')
  assert.deepEqual(v.unexpected_fields, ['extra'])
  assert.equal(verifyDoc({ results: { ok: true } }, spec).verdict, 'missing')
  assert.equal(verifyDoc({ results: {} }, null).verdict, 'no_spec')
  assert.equal(verifyDoc({}, spec).verdict, 'missing')
  assert.equal(worstVerdict(['pass', 'warn', 'fail']), 'fail')
  assert.equal(worstVerdict(['pass', 'invalid', 'fail']), 'invalid')
  assert.equal(worstVerdict([]), 'pass')
})

test('validateSpec accepts the bundled example specs', () => {
  for (const file of ['pcie_rx_margin.json', 'usb_tx_eye.json']) {
    const raw = JSON.parse(readFileSync(new URL(`../specs/${file}`, import.meta.url), 'utf8'))
    assert.deepEqual(validateSpec(raw, file), [], file)
  }
})

test('validateSpec rejects unknown checks and wrong value types', () => {
  const base = { spec_name: 's', version: '1', fields: {} as Record<string, unknown> }
  const errs = (fields: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    validateSpec({ ...base, fields, ...extra }).join('\n')
  assert.match(errs({ a: { type: 'number', check: { minimum: 1 } } }), /unknown check "minimum"/)
  assert.match(errs({ a: { type: 'number', check: { min: '15' } } }), /"min" must be a number/)
  assert.match(errs({ a: { type: 'bool', check: { min: 1 } } }), /unknown check "min" for type bool/)
  assert.match(errs({ a: { type: 'bool', check: { equals: 'yes' } } }), /"equals" must be a bool/)
  assert.match(errs({ a: { type: 'float' } }), /"type" must be one of/)
  assert.match(errs({ a: { type: 'enum' } }), /non-empty "values"/)
  assert.match(errs({ a: { type: 'enum', values: ['x'], check: { equals: 'y' } } }), /value listed in "values"/)
  assert.match(errs({ a: { type: 'number', check: { nominal: 1 } } }), /needs "tol" or "tol_pct"/)
  assert.match(errs({ a: { type: 'number', check: { min: 5, max: 1 } } }), /lower limit is above/)
  assert.match(errs({ a: { type: 'string', check: { regex: '(' } } }), /not a valid regular expression/)
  assert.match(errs({ a: { type: 'number', unit: 'mV', colour: 'red' } }), /unknown property "colour"/)
  assert.match(errs({ a: { type: 'number' } }, { owner: 'x' }), /Unknown top-level property "owner"/)
  assert.match(errs({ a: { type: 'number' } }, { overrides: [{ when: { skew: 'SS' }, fields: { b: {} } }] }), /no field "b"/)
  assert.match(errs({ a: { type: 'number' } }, { overrides: [{ when: { t: { above: 1 } }, fields: { a: {} } }] }), /unknown operator "above"/)
  assert.match(errs({ a: { type: 'number' } }, { overrides: [{ when: { s: 1 }, fields: { a: { type: 'int' } } }] }), /cannot change "type"/)
  assert.match(validateSpec({ ...base, fields: { a: { type: 'number' } } }, 'other.json').join(), /file name must be s\.json/)
})

test('statistics and capability', () => {
  const s = fieldStats([1, 2, 3, 4, 5], { min: 0, max: 6 })!
  assert.equal(s.n, 5)
  assert.equal(s.mean, 3)
  assert.equal(s.median, 3)
  assert.ok(Math.abs(s.std - Math.sqrt(2.5)) < 1e-12)
  assert.ok(Math.abs((s.cp as number) - 6 / (6 * Math.sqrt(2.5))) < 1e-12)
  assert.deepEqual(specLimits({ nominal: 100, tol_pct: 1 }), { lsl: 99, usl: 101 })
  assert.equal(fieldStats([], {}), null)
})
