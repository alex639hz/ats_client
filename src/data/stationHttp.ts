// Shared request handling for the station API. The browser hits /framework/*, which the
// Vite dev server proxies to FRAMEWORK_URL (see vite.config.ts).

export const UNREACHABLE_MESSAGE = 'Could not reach the server. Is the framework server running?'

// FastAPI's error "detail": a string, or a list of validation errors ({ loc, msg, ... }).
export function errorDetail(raw: unknown): string {
  if (typeof raw === 'string') return raw
  if (Array.isArray(raw)) {
    return raw
      .map((e) => {
        if (!e || typeof e !== 'object') return String(e)
        const { loc, msg } = e as { loc?: unknown; msg?: unknown }
        if (typeof msg !== 'string') return JSON.stringify(e)
        const where = Array.isArray(loc) ? loc.join('.') : ''
        return where ? `${where}: ${msg}` : msg
      })
      .join('; ')
  }
  return raw == null ? '' : JSON.stringify(raw)
}

// Sends the request and returns the response body (parsed JSON, or raw text when it is not
// JSON). Throws with the server's "detail" on an error status, and UNREACHABLE_MESSAGE when the
// request does not get through.
export async function stationRequest(url: string, init: RequestInit): Promise<unknown> {
  let res: Response
  try {
    res = await fetch(url, init)
  } catch {
    throw new Error(UNREACHABLE_MESSAGE)
  }
  const text = await res.text()
  let body: unknown = text
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    // non-JSON response; keep raw text
  }
  if (!res.ok) {
    const raw = body && typeof body === 'object' && 'detail' in body ? (body as { detail: unknown }).detail : text
    // The proxy answers with an empty 5xx when the server cannot be reached.
    throw new Error(errorDetail(raw) || `HTTP ${res.status}. Is the framework server running?`)
  }
  return body
}
