# Project Manifest — Javastro

Master index of all project documents and their purposes.

---

## Root Directory

| File | Description |
|------|-------------|
| `package.json` | npm package definition — name, version, exports, scripts |
| `README.md` | GitHub-facing documentation — setup, API reference, architecture |
| `LICENSE` | MIT license |
| `PROJECT_MANIFEST.md` | This file — master document index |

## `/src` — Library Source Code

| File | Description |
|------|-------------|
| `src/index.js` | **Entry point** — clean re-exports of all public API. Import target for consumers. |
| `src/astro-engine.js` | **Core engine** — AstroEngine class with natal chart, transit, synastry, aspect, and cosmodyne calculations. Ported from Rust chart.rs, sweph.rs, aspects.rs. (~985 lines with JSDoc) |
| `src/swisseph-bridge.js` | **WASM bridge** — Loads Swiss Ephemeris from CDN for planetary positions and ayanamsha. Houses delegated to native module. (~370 lines with JSDoc) |
| `src/sidereal-houses.js` | **Native Placidus calculator** — Pure spherical trigonometry house computation. No WASM dependency. Eliminates tropical zodiac as intermediary. (~308 lines) |

## `/demo` — Interactive Demo

| File | Description |
|------|-------------|
| `demo/index.html` | **Complete** interactive frontend (1,673 lines) — Celestial Observatory theme, three calculation modes (Natal/Synastry/Transits), timezone-aware input, location geocoding via Nominatim, filterable aspects, bidirectional cosmodyne scoring, collapsible sections, responsive layout |

## `/docs` — Project Documentation

| File | Description |
|------|-------------|
| `docs/PROJECT_PROGRESS_LOG.md` | Session-by-session change log with feature status tracking |
| `docs/TECHNICAL_ANALYSIS.md` | Architecture analysis, Rust→JS function mapping, WASM format notes |

## `/Old Files` — Archived Development Artifacts

| File | Description |
|------|-------------|
| `Old Files/proof-of-concept.html` | Session 1 WASM loading demo (superseded by library) |
| `Old Files/wasm-probe.html` | Session 2 WASM API format diagnostic tool |
| `Old Files/test-suite.html` | Session 2 verification test page (superseded by demo) |
