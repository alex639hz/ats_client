# ATS Client

## EV report generator

Turns electrical-validation test results in MongoDB into interactive reports, in three steps
(sidebar "EV report"):

1. **Query** – pick the data source (Database, or Demo data to try it without real results),
   project, phase and dates, and add filters on any field (`spec_name`, `port`,
   `results.eye_height_mv`, ...). "Check query" shows how many documents match and whether each
   `spec_name` has a spec file. "Build report" opens the report; "Copy link" gives a URL that
   rebuilds it.
2. **Spec configs** – one JSON file per `spec_name` in `specs/` lists the fields expected in
   `results` and the values that pass. The page shows every file and its problems.
3. **Report** – summary, a view per spec (heatmap, histogram, corners, trend, documents), and
   the details of any document. Click a row, tile or heatmap cell to filter every view.
   "Export HTML" saves one self-contained file to share.

### Run

```
npm install
npm run dev        # http://localhost:5173 ; sign in as guest
npm test           # unit tests, no database needed
```

The collection with the test documents is `ev.collection` in `src/config.json` (now `ev_demo`;
change it to your real collection when results arrive). Other settings (environment variables):
`MONGO_URL` (default `mongodb://localhost:27017`), `MONGO_DB` (default `ATSDB`), `EV_COLLECTION`
(overrides the config), `EV_SPECS_DIR` (default `./specs`), `EV_MAX_DOCS` (default 20000). The
app only reads the database.

`npm run seed:demo` writes the demo documents into `ATSDB.ev_demo` (only documents with an `_id`
starting with `demo-` are replaced). Dates are relative to today; re-run it to refresh them.

### Test documents

One document per test result. Common fields: `project`, `phase`, `spec_name`, `test_name`,
`operator`, `port`, `lane`, `skew`, `session_id`, `start_time` (date), `duration`,
`thermal { t_ambient, t_junction }`, `power [{ voltage, amper, is_svr }]`, `svr`, `ult`, and
`results` — the test-specific values, described by the spec file for `spec_name`.

### Writing a spec file

`specs/<spec_name>.json` (the file name must match `spec_name`):

```jsonc
{
  "$schema": "./spec.schema.json",      // autocomplete + checks in VS Code
  "spec_name": "pcie_rx_margin",
  "version": "1.2.0",                   // bump when a limit changes; reports record it
  "key": ["port", "lane"],
  "fields": {
    "eye_height_mv": { "type": "number", "unit": "mV", "required": true,
                       "check": { "min": 15, "warn_min": 17 } },
    "fw_version":    { "type": "string", "check": { "regex": "^\\d+\\.\\d+\\.\\d+$" }, "severity": "warn" }
  },
  "overrides": [
    { "when": { "skew": "SS", "thermal.t_junction": { "gte": 105 } },
      "fields": { "eye_height_mv": { "check": { "min": 12 } } } }
  ]
}
```

| Field type | Checks |
|---|---|
| `number`, `int` | `min` `max` `min_excl` `max_excl` `warn_min` `warn_max` `nominal`+`tol`/`tol_pct` `equals` `in` |
| `bool` | `equals` |
| `string` | `equals` `in` `regex` |
| `enum` (needs `values`) | `equals` `in` |
| `array` | `len_min` `len_max` `each` (a number check applied to every item) |

Per field: `required`, `severity` (`fail` default, `warn`, `info`), `unit`, `description`,
`display` (`scale`: `log`, `label`). `overrides`: the first rule whose `when` matches replaces
the listed fields' properties; conditions are a value or `{ eq ne gt gte lt lte in }`.

Verdicts: **pass**, **warn**, **fail**, **missing** (required field absent), **invalid** (wrong
type), **no_spec** (no valid spec file). A document gets its worst field verdict. **Margin** is
the signed distance to the nearest limit (negative = outside).

### Code map

| Path | What |
|---|---|
| `src/ev/verify.ts` | spec validation, overrides, checks, verdicts, margins |
| `src/ev/query.ts` | query rows → MongoDB filter, link encoding |
| `src/ev/demoData.ts`, `src/ev/match.ts` | demo documents and the in-memory filter for them |
| `server/evApi.ts` | `/api/ev/*`: specs, fields, values, check, report |
| `src/components/ev/` | Query, Spec configs and Report pages, charts, HTML export |
| `specs/` | spec files and `spec.schema.json` |
| `tests/` | unit tests |

---

# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
