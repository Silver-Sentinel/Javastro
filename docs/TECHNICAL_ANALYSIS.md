# Technical Analysis: Swiss Ephemeris C → JavaScript Translation

## Executive Summary

**The Problem:** The Rust-based EZ Astro Calculator (Metamystic-X) uses the Swiss Ephemeris C library 
via FFI for high-precision astronomical calculations. "Conventional" JavaScript astronomy libraries 
lack the fidelity needed for professional-grade sidereal astrology. The goal is to build a matchmaking 
website entirely in HTML/CSS/JavaScript that achieves identical calculation precision.

**The Solution:** The Swiss Ephemeris C library can be compiled to WebAssembly (WASM) and run natively 
in all modern browsers. The library includes a built-in **Moshier semi-analytical planetary theory** 
that is purely mathematical — requiring NO external data files — and delivers sub-arcsecond precision. 
This gives us the **exact same calculation engine** as the Rust app, running entirely client-side.

**Key Insight:** The precision difference between the Moshier method (~0.1 arcsec) and the .se1 
ephemeris files (~0.001 arcsec) is 0.0001°. Since astrological orbs range from 2° to 10°, this 
difference is **completely invisible** to any astrological calculation.

---

## 1. How the Rust Calculator Works

### Calculation Pipeline
```
User Input (date, time, lat/lon)
  → swe_set_ephe_path()           // Point to .se1 ephemeris files
  → swe_set_sid_mode(0, 0, 0)     // Set Fagan-Bradley ayanamsha
  → swe_julday()                  // Convert date → Julian Day
  → swe_calc_ut(jd, planet,       // Calculate planetary positions
      SEFLG_SIDEREAL |            //   in sidereal zodiac
      SEFLG_SPEED |               //   with speed (for retrograde)
      SEFLG_NONUT)                //   no nutation (mean equinox)
  → swe_houses_ex2(jd,            // Calculate house cusps
      SEFLG_SIDEREAL | SEFLG_NONUT,
      lat, lon, 'P')              //   Placidus house system
  → Post-processing               // South Node, Part of Fortune, Vertex
```

### Critical Constants from sweph.rs
| Constant | Value | Purpose |
|----------|-------|---------|
| FAGAN_BRADLEY_AYANAMSA | 0 (SE_SIDM_FAGAN_BRADLEY) | Sidereal zodiac mode |
| PLACIDUS_HOUSE_SYSTEM | 'P' (80) | House system |
| SEFLG_SIDEREAL | 65536 (0x10000) | Sidereal coordinate flag |
| SEFLG_SPEED | 256 (0x100) | Include speed in results |
| SEFLG_NONUT | 1024 (0x400) | No nutation correction |
| SE_GREG_CAL | 1 | Gregorian calendar |

### Bodies Calculated via SwissEph
| Body | SE ID | Notes |
|------|-------|-------|
| Sun | 0 | |
| Moon | 1 | |
| Mercury | 2 | |
| Venus | 3 | |
| Mars | 4 | |
| Jupiter | 5 | |
| Saturn | 6 | |
| Uranus | 7 | |
| Neptune | 8 | |
| Pluto | 9 | |
| True Node | 11 | North Node |
| Lilith | 12 | Mean Apogee |
| Chiron | 15 | |

### Bodies Calculated Programmatically (not via SwissEph)
| Body | Calculation |
|------|-------------|
| South Node | North Node longitude + 180° |
| Part of Fortune | Day: ASC + Moon - Sun; Night: ASC + Sun - Moon |
| Vertex | From ascmc[3] in swe_houses_ex2 output |

---

## 2. Swiss Ephemeris Architecture: Three Computation Backends

The Swiss Ephemeris C library has three modes of planetary computation:

### Backend 1: Swiss Ephemeris Files (.se1)
- Reads binary `.se1` ephemeris files (compressed JPL DE431)
- Precision: ~0.001 arcseconds
- Requires: ~90MB of data files
- Flag: `SEFLG_SWIEPH` (default)
- **This is what the Rust app uses**

### Backend 2: JPL Development Ephemeris
- Reads NASA JPL DE431 files directly
- Precision: Maximum possible (~0.001 arcsec)
- Requires: ~2.9GB of data files
- Flag: `SEFLG_JPLEPH`

### Backend 3: Moshier Semi-Analytical Theory ← THE KEY
- **Pure mathematical computation — NO external files needed**
- Precision: ~0.1 arcseconds (still sub-arcsecond!)
- Range: 3000 BCE to 3000 CE
- Flag: `SEFLG_MOSEPH`
- Based on Steve Moshier's analytical planetary theory
- Uses Chebyshev polynomial series for planetary positions
- **This is the SwissEph fallback when no files are found**

### Precision Comparison for Astrology
```
Calculation Backend    Precision      Error vs .se1
─────────────────────────────────────────────────────
JPL DE431              ~0.001 arcsec  reference
Swiss Ephem (.se1)     ~0.001 arcsec  ~0.000°
Moshier (analytical)   ~0.1 arcsec    ~0.00003°
─────────────────────────────────────────────────────
Astrological orbs:     2° to 10°      IRRELEVANT
```

**Conclusion: Moshier precision is MORE than sufficient for astrology.** The 0.00003° 
difference is invisible — it's the difference between 15°23'45.0" and 15°23'45.1".

---

## 3. Available JavaScript/WASM Approaches (Evaluated)

### Approach A: swisseph-wasm (WASM compilation) ← RECOMMENDED
- **Source**: github.com/prolaxu/swisseph-wasm
- **Method**: Swiss Ephemeris C code compiled to WebAssembly via Emscripten
- **Pros**: 
  - Exact same C code as Rust app uses, just compiled to different target
  - Full API: `swe_calc_ut`, `swe_houses_ex2`, `swe_set_sid_mode`, everything
  - CDN-loadable with single `<script>` tag
  - Zero dependencies, self-contained WASM binary
  - Works in all modern browsers (Chrome 61+, Firefox 60+, Safari 11+, Edge 16+)
  - Sub-millisecond calculation speed
  - 106 tests with 86% coverage
- **Cons**:
  - ~2MB WASM binary to load (one-time)
  - GPL/AGPL license (same as SwissEph itself)

### Approach B: Moshier-Ephemeris-JS (Pure JavaScript)
- **Source**: github.com/0xStarcat/Moshier-Ephemeris-JS
- **Method**: Steve Moshier's algorithms ported to ES6 JavaScript
- **Pros**: Pure JS, no WASM needed, clean ES6 code
- **Cons**: 
  - MISSING: House systems (no swe_houses equivalent!)
  - MISSING: Sidereal mode / ayanamsha calculations
  - MISSING: swe_houses_ex2 for Placidus cusps
  - Would need significant additional work
  - Only tropical positions natively

### Approach C: Direct C-to-JS Translation
- **Method**: Manually translate the SwissEph C source to JavaScript
- **Pros**: Full control, pure JS
- **Cons**: 
  - SwissEph is ~700KB+ of complex C code (8600+ lines in sweph.c alone)
  - Would take weeks/months of work
  - High risk of translation errors
  - Maintenance burden for updates

### Decision: Approach A (swisseph-wasm)
This is the clear winner. It gives us the identical calculation engine with the least 
effort and highest reliability. The WASM binary is the Swiss Ephemeris C code itself, 
just compiled to a browser-compatible format.


---

## 4. Exact Function Mapping: Rust FFI → JavaScript WASM

Here is the 1:1 mapping between the Rust calculator's SwissEph calls and 
the JavaScript equivalent using swisseph-wasm:

### Initialization
```
// RUST (sweph.rs)
swe_set_ephe_path(path_cstr.as_ptr());
swe_set_sid_mode(0, 0.0, 0.0);

// JAVASCRIPT (swisseph-wasm)
const swe = new SwissEph();
await swe.initSwissEph();
// No ephe path needed — Moshier fallback activates automatically
swe.set_sid_mode(swe.SE_SIDM_FAGAN_BRADLEY, 0, 0);
```

### Julian Day Calculation
```
// RUST
swe_julday(year, month, day, hour + min/60 + sec/3600, SE_GREG_CAL)

// JAVASCRIPT
swe.julday(year, month, day, hour + min/60 + sec/3600, swe.SE_GREG_CAL)
// Returns: identical Julian Day number (same algorithm)
```

### Planetary Position Calculation
```
// RUST
let flags = SEFLG_SIDEREAL | SEFLG_SPEED | SEFLG_NONUT;  // 65536 | 256 | 1024
swe_calc_ut(jd, planet_id, flags, xx.as_mut_ptr(), serr.as_mut_ptr());
// xx[0] = longitude, xx[1] = latitude, xx[2] = distance, xx[3] = speed

// JAVASCRIPT
const flags = swe.SEFLG_SIDEREAL | swe.SEFLG_SPEED | swe.SEFLG_NONUT;
const result = swe.calc_ut(jd, planetId, flags);
// result[0] = longitude, result[1] = latitude, result[2] = distance, result[3] = speed
```

### House Calculation
```
// RUST
swe_houses_ex2(jd, SEFLG_SIDEREAL | SEFLG_NONUT, lat, lon, 'P',
    cusps, ascmc, cusp_speed, ascmc_speed, serr);
// cusps[1..12] = house cusps
// ascmc[0] = ASC, ascmc[1] = MC, ascmc[3] = Vertex

// JAVASCRIPT
const houses = swe.houses_ex2(jd, swe.SEFLG_SIDEREAL | swe.SEFLG_NONUT,
    lat, lon, 'P');
// houses.cusps[1..12] = house cusps (0-indexed: cusps[0] unused)
// houses.ascmc[0] = ASC, houses.ascmc[1] = MC, houses.ascmc[3] = Vertex
```

### Planet ID Mapping (identical in both)
```javascript
const PLANETS = {
    Sun: 0, Moon: 1, Mercury: 2, Venus: 3, Mars: 4,
    Jupiter: 5, Saturn: 6, Uranus: 7, Neptune: 8, Pluto: 9,
    TrueNode: 11,  // North Node (True)
    Lilith: 12,    // Mean Apogee (Black Moon Lilith)
    Chiron: 15     // Minor planet
};
```

---

## 5. What the JavaScript Engine Must Implement

Beyond the SwissEph WASM calls, the Rust calculator has additional logic that 
must be replicated in JavaScript:

### 5a. Longitude Normalization
```javascript
function normalizeLongitude(lon) {
    let result = lon % 360;
    if (result < 0) result += 360;
    return result;
}
```

### 5b. South Node Calculation
```javascript
const southNodeLon = (northNodeLon + 180) % 360;
```

### 5c. Part of Fortune Calculation
```javascript
function calculateFortuna(asc, sunLon, moonLon, sunHouse) {
    const isDayBirth = sunHouse >= 7; // Sun in houses 7-12 = above horizon
    let fortuna;
    if (isDayBirth) {
        fortuna = (asc + moonLon - sunLon) % 360;
    } else {
        fortuna = (asc + sunLon - moonLon) % 360;
    }
    if (fortuna < 0) fortuna += 360;
    return fortuna;
}
```

### 5d. House Placement
```javascript
function getHouse(longitude, cusps) {
    for (let i = 0; i < 12; i++) {
        const current = cusps[i];
        const next = cusps[(i + 1) % 12];
        if (next > current) {
            if (longitude >= current && longitude < next) return i + 1;
        } else { // wrap around 0°
            if (longitude >= current || longitude < next) return i + 1;
        }
    }
    return 1;
}
```

### 5e. Zodiac Sign from Longitude
```javascript
const SIGNS = ['Aries','Taurus','Gemini','Cancer','Leo','Virgo',
               'Libra','Scorpio','Sagittarius','Capricorn','Aquarius','Pisces'];
function getSign(longitude) {
    return SIGNS[Math.floor(longitude / 30) % 12];
}
```

### 5f. Aspect Calculation (from aspects.rs)
All aspect logic (orbs, Gaussian intensity, harmony coefficients, cosmodyne scoring) 
is pure math and translates directly to JavaScript without any library dependencies.

---

## 6. Architecture for the Matchmaking Website

```
┌─────────────────────────────────────────────┐
│  Matchmaking Website (HTML/CSS/JavaScript)  │
│                                             │
│  ┌─────────────────────────────────────┐    │
│  │ UI Layer (HTML/CSS)                 │    │
│  │  - Birth data input forms           │    │
│  │  - Chart visualization (SVG/Canvas) │    │
│  │  - Match results display            │    │
│  └──────────────┬──────────────────────┘    │
│                 │                            │
│  ┌──────────────▼──────────────────────┐    │
│  │ Astrology Engine (astro-engine.js)  │    │
│  │  - Chart calculation orchestration  │    │
│  │  - Aspect detection                 │    │
│  │  - Cosmodyne scoring                │    │
│  │  - Synastry analysis                │    │
│  │  - Match compatibility scoring      │    │
│  └──────────────┬──────────────────────┘    │
│                 │                            │
│  ┌──────────────▼──────────────────────┐    │
│  │ SwissEph Bridge (swisseph-bridge.js)│    │
│  │  - Wraps swisseph-wasm API          │    │
│  │  - Handles WASM initialization      │    │
│  │  - Provides clean async interface   │    │
│  │  - Flag constants                   │    │
│  └──────────────┬──────────────────────┘    │
│                 │                            │
│  ┌──────────────▼──────────────────────┐    │
│  │ swisseph-wasm (WASM Module)         │    │
│  │  - Swiss Ephemeris C → WebAssembly  │    │
│  │  - Moshier analytical backend       │    │
│  │  - ~0.1 arcsec precision            │    │
│  │  - No external files needed         │    │
│  │  - CDN-hosted                       │    │
│  └─────────────────────────────────────┘    │
└─────────────────────────────────────────────┘
```

---

## 7. Verification Strategy

To ensure the JavaScript port matches the Rust calculator:

1. **Test with known birth data** — Compare planetary positions between Rust 
   app and JS port for the same date/time/location
2. **Cross-reference with Astro.com** — Independent verification source
3. **Tolerance threshold** — Positions should match within 0.01° (36 arcsec), 
   which accounts for the Moshier vs .se1 difference
4. **Aspect verification** — Same aspects should be detected with same orbs
5. **Cosmodyne verification** — Compatibility scores should be identical 
   (these depend only on planetary positions + orbs)
