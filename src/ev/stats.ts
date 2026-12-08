// Summary statistics and process capability for one numeric field.

import type { Check } from './types.ts'

export interface FieldStats {
  n: number
  mean: number
  std: number
  min: number
  max: number
  p05: number
  median: number
  p95: number
  lsl: number | null
  usl: number | null
  cp: number | null
  cpk: number | null
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN
  const pos = (sorted.length - 1) * q
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

// Lower / upper spec limits implied by a check (nominal ± tol counts as both).
export function specLimits(check: Check | undefined): { lsl: number | null; usl: number | null } {
  if (!check) return { lsl: null, usl: null }
  let lsl = check.min ?? check.min_excl ?? null
  let usl = check.max ?? check.max_excl ?? null
  if (typeof check.nominal === 'number') {
    const tol = check.tol ?? (check.tol_pct !== undefined ? (Math.abs(check.nominal) * check.tol_pct) / 100 : null)
    if (tol !== null) {
      lsl = lsl === null ? check.nominal - tol : Math.max(lsl, check.nominal - tol)
      usl = usl === null ? check.nominal + tol : Math.min(usl, check.nominal + tol)
    }
  }
  return { lsl, usl }
}

export function fieldStats(values: number[], check?: Check): FieldStats | null {
  const v = values.filter((x) => Number.isFinite(x))
  if (v.length === 0) return null
  const sorted = [...v].sort((a, b) => a - b)
  const n = v.length
  const mean = v.reduce((s, x) => s + x, 0) / n
  const std = n > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (n - 1)) : 0
  const { lsl, usl } = specLimits(check)
  let cp: number | null = null
  let cpk: number | null = null
  if (std > 0) {
    if (lsl !== null && usl !== null) cp = (usl - lsl) / (6 * std)
    const parts: number[] = []
    if (lsl !== null) parts.push((mean - lsl) / (3 * std))
    if (usl !== null) parts.push((usl - mean) / (3 * std))
    if (parts.length) cpk = Math.min(...parts)
  }
  return {
    n,
    mean,
    std,
    min: sorted[0],
    max: sorted[n - 1],
    p05: quantile(sorted, 0.05),
    median: quantile(sorted, 0.5),
    p95: quantile(sorted, 0.95),
    lsl,
    usl,
    cp,
    cpk,
  }
}
