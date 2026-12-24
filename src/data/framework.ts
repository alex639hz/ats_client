// Calls to the test framework API. The browser hits /framework/*, which the
// Vite dev server proxies to FRAMEWORK_URL (see vite.config.ts).
import { stationRequest } from './stationHttp.ts'

export type FrameworkAction = 'start' | 'stop'

// Label of the station procedure that runs the loaded tests (ats_station heartbeat_proc.py
// reports its running state as is_validating).
export const VALIDATOR_LABEL = 'validator'

export type ValidationAction = 'start' | 'stop' | 'terminate'

// Station control API (ats_station api_control.py): start is POST /station/start-validate,
// the other actions are POST /station/{action}/validator.
// The station id is not part of the URL yet: like every /framework call, this goes to the one
// server FRAMEWORK_URL points at.
function validationCommandUrl(action: ValidationAction): string {
  return action === 'start' ? '/framework/station/start-validate' : `/framework/station/${action}/${VALIDATOR_LABEL}`
}

export async function sendValidationCommand(action: ValidationAction, _stationId: string): Promise<unknown> {
  // No body: start-validate runs the suite saved with load_tests (see validation.ts).
  return stationRequest(validationCommandUrl(action), { method: 'POST' })
}

// POST /station/start-validate: runs the suite last saved with loadTestsOnStation().
// Success only means the run was queued; it says nothing about results. On any error the
// station starts nothing.
export async function startValidation(): Promise<void> {
  await sendValidationCommand('start', '')
}

export async function sendFrameworkCommand(action: FrameworkAction, test = 'dut_test'): Promise<unknown> {
  const res = await fetch(`/framework/${action}/${encodeURIComponent(test)}`, { method: 'POST' })
  const text = await res.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // non-JSON response; keep raw text
  }
  if (!res.ok) {
    const detail =
      body && typeof body === 'object' && 'detail' in body ? String((body as { detail: unknown }).detail) : text
    throw new Error(detail || `HTTP ${res.status}`)
  }
  return body
}
