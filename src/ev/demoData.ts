// Synthetic EV test documents for the "Demo data" source and the tests.
// Deterministic: the same call always returns the same documents (dates relative to `now`).
// Matches specs/pcie_rx_margin.json and specs/usb_tx_eye.json; "ddr_write_leveling" has no spec
// file on purpose, and a few documents carry automation mistakes (missing / wrong-type / extra fields).

import type { EvDoc } from './types.ts'

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const SKEWS = ['TT', 'SS', 'FF'] as const
const OPERATORS = ['dana', 'yossi', 'mira', 'avi']
const CORNERS = [
  { voltage: 0.95, t_junction: -10 },
  { voltage: 1.0, t_junction: 25 },
  { voltage: 1.05, t_junction: 105 },
]

function round(n: number, digits: number): number {
  const f = 10 ** digits
  return Math.round(n * f) / f
}

export function makeDemoDocs(
  projects: string[] = ['Project A', 'Project B', 'Project C'],
  phases: string[] = ['A0', 'A1', 'A2', 'A3'],
  now: Date = new Date(),
): EvDoc[] {
  const rand = mulberry32(20261208)
  const gauss = () => {
    const u = Math.max(rand(), 1e-9)
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand())
  }
  const docs: EvDoc[] = []
  let seq = 0
  const id = () => `demo-${String(++seq).padStart(6, '0')}`
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())

  projects.forEach((project, pi) => {
    phases.forEach((phase, phi) => {
      // Three sessions per project/phase: today, 3 days ago, 8 days ago; one skew and corner each.
      ;[0, 3, 8].forEach((daysAgo, si) => {
        const skew = SKEWS[(si + pi + phi) % 3]
        const corner = CORNERS[(si + phi) % 3]
        const operator = OPERATORS[(si + pi * 2 + phi) % OPERATORS.length]
        const session_id = `${project.replace(/\s+/g, '').toLowerCase()}-${phase}-s${si + 1}`
        let t = today - daysAgo * 86400000 + (8 + si) * 3600000
        const common = (spec_name: string, test_name: string, port: number, lane: number, duration: number): EvDoc => {
          t += duration * 1000
          return {
            _id: id(),
            project,
            phase,
            spec_name,
            test_name,
            operator,
            port,
            lane,
            skew,
            session_id,
            start_time: new Date(t),
            duration,
            thermal: { t_ambient: corner.t_junction <= 0 ? -15 : corner.t_junction > 50 ? 85 : 23, t_junction: corner.t_junction },
            power: [
              { voltage: corner.voltage, amper: round(2.1 + rand() * 0.3, 3), is_svr: true },
              { voltage: 1.8, amper: round(0.4 + rand() * 0.05, 3), is_svr: false },
            ],
            svr: { rail: 'VCCIO', setpoint: corner.voltage },
            ult: { lot: `L${100 + pi}`, wafer: 3 + phi, x: 12, y: 7 + si },
          }
        }

        const skewPenalty = skew === 'SS' ? -3 : skew === 'FF' ? 1 : 0
        const tempPenalty = corner.t_junction >= 100 ? -3.5 : corner.t_junction < 0 ? -1 : 0
        const voltBonus = (corner.voltage - 1) * 40

        // PCIe receiver margining: 4 ports x 8 lanes. Port 3 lane 5 is a weak lane.
        for (let port = 0; port < 4; port++) {
          for (let lane = 0; lane < 8; lane++) {
            const weak = port === 3 && lane === 5 ? -7 : 0
            const laneOffset = Math.sin(port * 8 + lane) * 1.5
            const eh = 23 + skewPenalty + tempPenalty + voltBonus + weak + laneOffset + gauss() * 1.6
            const ew = 0.42 + (skewPenalty + tempPenalty + weak) * 0.012 + gauss() * 0.02
            const doc = common('pcie_rx_margin', 'rx_lane_margin', port, lane, 40 + Math.round(rand() * 20))
            const results: Record<string, unknown> = {
              eye_height_mv: round(eh, 2),
              eye_width_ui: round(ew, 3),
              ber: Number((10 ** (-13.5 + (eh < 15 ? 2 : 0) + gauss() * 0.4)).toPrecision(3)),
              link_speed: '32GT',
              ref_clk_mhz: round(100 + gauss() * 0.01, 4),
              training_ok: !(weak && rand() < 0.3),
              fw_version: '4.2.1',
            }
            // Automation mistakes, a handful per data set.
            const r = rand()
            if (r < 0.004) delete results.eye_width_ui
            else if (r < 0.008) results.eye_height_mv = `${results.eye_height_mv} mV`
            else if (r < 0.014) results.debug_raw = 'scope dump 0x1f'
            if (rand() < 0.01) results.fw_version = '4.2.1-dev'
            docs.push({ ...doc, results })
          }
        }

        // USB transmitter eye: 2 ports x 2 lanes.
        for (let port = 0; port < 2; port++) {
          for (let lane = 0; lane < 2; lane++) {
            const doc = common('usb_tx_eye', 'tx_compliance_eye', port, lane, 25 + Math.round(rand() * 10))
            const base = 400 + voltBonus * 2
            docs.push({
              ...doc,
              results: {
                eye_height_mv: round(150 + skewPenalty * 8 + tempPenalty * 6 + gauss() * 14, 1),
                eye_width_ps: round(58 + skewPenalty * 2 + gauss() * 5, 1),
                jitter_rms_ps: round(1.6 - skewPenalty * 0.1 - tempPenalty * 0.08 + Math.abs(gauss()) * 0.35, 3),
                rise_time_ps: round(35 - skewPenalty * 1.5 + gauss() * 2.5, 2),
                de_emphasis_db: lane === 0 ? -3.5 : -6,
                mask_hits: rand() < 0.04 ? 1 + Math.floor(rand() * 3) : 0,
                level_samples_mv: [0, 1, 2, 3, 4].map(() => round(base + gauss() * 6, 1)),
              },
            })
          }
        }

        // DDR write leveling: no spec file exists for it.
        for (let ch = 0; ch < 4; ch++) {
          const doc = common('ddr_write_leveling', 'wl_sweep', ch, 0, 15)
          docs.push({ ...doc, results: { dqs_delay_ps: round(120 + gauss() * 8, 1), passed: rand() > 0.05 } })
        }
      })
    })
  })
  return docs
}
