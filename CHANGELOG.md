# Changelog

## Unreleased

### Added
- **Setup page** under Station in the sidebar: pick a station, then set its project, phase,
  board type and unit type and save. Saved setups are kept in browser storage per station
  (`ats.stationSetup`). Board and unit type options come from `station` in `src/config.json`.
- **Instruments** on the Setup page: each row picks an instrument type and model; click a row to
  open its VISA address, name and serial number. A station needs exactly two power supplies and
  one DMM, and may have one thermal unit; Save stays disabled until the list meets that. Types and
  models come from `station.instrumentTypes` in `src/config.json`. Setups saved before this get
  the default list (2 power supplies + 1 DMM).
- **Validation section** in the sidebar ("Test list"): pick a station (sets project, board and
  DUT from the station), a silicon validation test, and any number of ports, lanes and corners
  (temperature-voltage presets). "Add to list" adds one test per combination of the selected
  ports, lanes and corners (e.g. p0, p1 × l0, l1 × c0, c1 gives 8 tests); an empty selection adds
  no dimension. Rows can be removed or the whole list cleared. Options are demo data from
  `src/data/validation.ts`.

## 0.1.1 — 2026-12-08

### Added
- `npm run seed:demo`: writes the 1,440 demo documents into `ATSDB.ev_demo` (replaces only
  `_id: demo-*`, adds indexes on project/phase/start_time and spec_name/start_time).
- The collection is set by `ev.collection` in `src/config.json` (default now `ev_demo`), read on
  every request; `EV_COLLECTION` still overrides it.

## 0.1.0 — 2026-12-08

First version of the EV report generator (query → spec config → report).

### Added
- **Query page** (sidebar "EV report › 1. Query"): data source (database or demo data), the
  project / phase / date selectors, filter rows (EQ NE GT LT GTE LTE IN NIN EXISTS MATCHES) with
  field and value suggestions, live problems list, "Check query" (count + spec_names found and
  whether each has a spec file), MongoDB filter preview, saved queries (browser storage, export /
  import as JSON), "Copy link" (`#report=<query>` opens the report).
- **Spec configs** in `specs/<spec_name>.json`, checked by `specs/spec.schema.json` in the editor
  and by `validateSpec()` on the server. Two example specs that match the demo data.
- **Verification** (`src/ev/verify.ts`): checks min / max (inclusive and exclusive), warn band,
  nominal ± tol / tol_pct, equals, in, regex, array length and `each`; severity; overrides (first
  matching rule wins); verdicts pass / warn / fail / missing / invalid / no_spec; margin to the
  nearest limit; unexpected fields.
- **Report page**: summary (tiles, by spec / operator / session, test timeline, data problems),
  spec view (field statistics with Cp / Cpk, port × lane heatmap by margin or verdict, histogram
  with limit lines, comparison by skew / voltage / Tj / operator / port / session, trend over
  time, sortable document table), document details. Clicking a row, tile or heatmap cell filters
  every view.
- **Export HTML**: one self-contained file (data, JS, CSS inline; no external URLs) with the
  query and spec versions used, sortable tables and a details dialog per document.
- **API** `/api/ev/{specs,fields,values,check,report}` in `server/evApi.ts`, read only.
- Tests: `npm test` (Node's built-in runner, no database needed).

### Choices made (simplest option that works)
- Backend in TypeScript as Vite middleware, like the existing `/api/runtime`, so the
  verification code is shared by server, UI and tests. Works with `npm run dev` and
  `npm run preview`.
- Verification runs on the server when a report is built; nothing is written to MongoDB.
- Documents are read in one `find` and the count is checked against `countDocuments`; a mismatch
  or a query above `EV_MAX_DOCS` (default 20,000) stops the build with an error.
- Charts are hand-written SVG (no chart library) so the export needs no external files.
  Tooltips use the browser's native SVG tooltips.
- The browser sends query rows, never a raw MongoDB filter; field names are restricted to
  letters, digits, `_` and dots, so operators such as `$where` cannot be injected.
- "3" in a filter matches both the string "3" and the number 3.
- Verdict ranking for the document verdict: invalid > missing > fail > warn > pass (automation
  and spec problems surface above test failures).
