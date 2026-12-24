// The station's load_tests and start-validate calls, against a mocked fetch (no station needed).
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { startValidation } from '../src/data/framework.ts'
import { UNREACHABLE_MESSAGE } from '../src/data/stationHttp.ts'
import { loadTestsOnStation, type TestRequest } from '../src/data/validation.ts'

interface Call {
  url: string
  init: RequestInit
}

const realFetch = globalThis.fetch
let calls: Call[] = []

// Answers every request with this status and body (an object is sent as JSON).
function mockFetch(status: number, body: unknown) {
  calls = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    const text = typeof body === 'string' ? body : JSON.stringify(body)
    return new Response(text, { status })
  }) as typeof fetch
}

function mockUnreachable() {
  calls = []
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    throw new TypeError('fetch failed')
  }) as typeof fetch
}

afterEach(() => {
  globalThis.fetch = realFetch
})

const TEST: TestRequest = {
  station: 'station-01',
  project: 'Project A',
  board: 'BRD-A0-01',
  dut: 'DUT-A-001',
  test: 'usb_test_example_proc',
  test_name: 'USB TX eye',
  port: 'port0',
  lane: 'lane0',
  corner: { name: 'corner1', voltage: 0.9, temperature: 25 },
}

test('load_tests: posts the JSON array and returns saved/path', async () => {
  mockFetch(200, { saved: 1, path: 'configs/testers.json' })
  const result = await loadTestsOnStation([TEST])
  assert.deepEqual(result, { saved: 1, path: 'configs/testers.json' })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/framework/station/load_tests')
  assert.equal(calls[0].init.method, 'POST')
  assert.deepEqual(calls[0].init.headers, { 'Content-Type': 'application/json' })
  assert.deepEqual(JSON.parse(calls[0].init.body as string), [TEST])
})

test('load_tests: never sends an empty list or a test without an id', async () => {
  mockFetch(200, { saved: 0, path: 'x' })
  await assert.rejects(loadTestsOnStation([]), /empty list/)
  await assert.rejects(loadTestsOnStation([{ ...TEST, test: '' }]), /Test #1 has no test id/)
  assert.equal(calls.length, 0)
})

test('load_tests: a 200 with another body is an error', async () => {
  mockFetch(200, 'OK')
  await assert.rejects(loadTestsOnStation([TEST]), /did not confirm the save/)
})

test('load_tests: 422 array detail and 500 string detail', async () => {
  mockFetch(422, { detail: [{ loc: ['body', 0], msg: 'Input should be a valid dictionary', type: 'dict_type' }] })
  await assert.rejects(loadTestsOnStation([TEST]), { message: 'body.0: Input should be a valid dictionary' })
  mockFetch(500, { detail: 'testers.json not written' })
  await assert.rejects(loadTestsOnStation([TEST]), { message: 'testers.json not written' })
})

test('load_tests: unreachable server', async () => {
  mockUnreachable()
  await assert.rejects(loadTestsOnStation([TEST]), { message: UNREACHABLE_MESSAGE })
})

test('start-validate: POST with no body', async () => {
  mockFetch(200, '"OK"')
  await startValidation()
  assert.equal(calls.length, 1)
  assert.equal(calls[0].url, '/framework/station/start-validate')
  assert.equal(calls[0].init.method, 'POST')
  assert.equal(calls[0].init.body, undefined)
  assert.equal(calls[0].init.headers, undefined)
})

test('start-validate: error statuses show the string detail', async () => {
  for (const [status, detail] of [
    [400, 'testers.json has no tests'],
    [404, "procedure 'validator' not found"],
    [500, 'testers.json not readable'],
  ] as const) {
    mockFetch(status, { detail })
    await assert.rejects(startValidation(), { message: detail })
  }
})

test('start-validate: empty 5xx from the proxy, and unreachable server', async () => {
  mockFetch(502, '')
  await assert.rejects(startValidation(), /HTTP 502\. Is the framework server running\?/)
  mockUnreachable()
  await assert.rejects(startValidation(), { message: UNREACHABLE_MESSAGE })
})
