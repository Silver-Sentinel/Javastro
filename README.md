# 🔭 Javastro

**A complete sidereal astrology calculation library for the browser.**

Computes natal charts, transits, synastry, aspects, and compatibility scores using the **Fagan-Bradley sidereal zodiac** with **Placidus house system** — powered by the Swiss Ephemeris compiled to WebAssembly, with a **native sidereal Placidus house calculator** built from pure spherical trigonometry.

**Zero dependencies. No build step. No server required.**

```html
<script type="module">
import { AstroEngine } from './src/index.js';

const engine = new AstroEngine();
await engine.init();

const chart = engine.calculateChart({
    year: 1990, month: 6, day: 15,
    hour: 18.5,       // 6:30 PM UTC
    lat: 40.7128,     // New York City
    lon: -74.006
});

console.log(chart.positions);
// → [{ body: 'Sun', sign: 'Taurus', degreeInSign: 29.78, house: 9, ... }, ...]
</script>
```

---

## Features

| Feature | Description |
|---------|-------------|
| **Natal Charts** | 16 celestial bodies (Sun through Chiron + derived points), native Placidus houses, angles |
| **Aspects** | 10 aspect types with Gaussian intensity model and luminary orb bonuses |
| **Synastry** | Two-person chart comparison with house overlays |
| **Cosmodyne Scoring** | Quantitative compatibility percentage (0–100%) |
| **Transits** | Current planet positions against any natal chart |
| **Sidereal** | Fagan-Bradley ayanamsha (Western sidereal standard) |
| **Precise** | Swiss Ephemeris Moshier backend — 0.1 arcsecond accuracy |
| **Browser-Ready** | Pure ES modules, loads WASM from CDN automatically |

## Quick Setup

1. **Download or clone** this repository
2. **Serve it over HTTP** (required for WASM loading):
   ```bash
   # Any of these work:
   npx serve . -p 8080
   python -m http.server 8080
   php -S localhost:8080
   ```
3. **Open the demo** at `http://localhost:8080/demo/`
4. **Import in your project**:
   ```javascript
   import { AstroEngine } from './src/index.js';
   ```

> **Note:** Files must be served over HTTP(S). Opening HTML files directly via `file://` won't work because browsers block WASM loading from the local filesystem for security reasons.

---

## API Reference

### `AstroEngine`

The primary class for all calculations.

```javascript
const engine = new AstroEngine();
await engine.init();  // Loads Swiss Ephemeris WASM (~2s first load, cached after)
```

#### `engine.calculateChart(input)` → `Chart`

Calculate a complete natal chart.

```javascript
const chart = engine.calculateChart({
    year: 1990,       // Full year
    month: 6,         // 1-12
    day: 15,          // 1-31
    hour: 18.5,       // Decimal hours in UTC (6:30 PM = 18.5)
    lat: 40.7128,     // Latitude: north = positive, south = negative
    lon: -74.006,     // Longitude: east = positive, west = negative
    name: 'Jane',     // Optional — stored in metadata
    gender: 'F'       // Optional — stored in metadata
});
```

**Important:** The `hour` parameter must be in **UTC**, not local time. Convert first:
```javascript
// Example: 2:30 PM Eastern Daylight Time (EDT = UTC-4)
const hour = 14.5 + 4;  // → 18.5 UTC
```

**Returns** a `Chart` object:
```javascript
{
    positions: [
        {
            body: 'Sun',           // Body identifier
            longitude: 59.783,     // Sidereal ecliptic longitude (0–360°)
            sign: 'Taurus',        // Zodiac sign name
            degreeInSign: 29.783,  // Degrees within the sign (0–30°)
            house: 9,              // House number (1–12)
            retrograde: false,     // true if moving backward
            speed: 0.953           // Degrees/day (negative = retrograde)
        },
        // ... 15 more bodies
    ],
    angles: [
        { angle: 'Ascendant', longitude: 169.088, sign: 'Virgo', degreeInSign: 19.088 },
        { angle: 'Midheaven', longitude: 81.315, sign: 'Gemini', degreeInSign: 21.315 }
    ],
    houses: {
        cusps: [169.08, 196.16, ...],  // 12 cusp longitudes
        system: 'Placidus'
    },
    meta: {
        name: 'Jane',
        julianDay: 2448058.27,
        isDayBirth: true,
        input: { year: 1990, month: 6, day: 15, hour: 18.5, lat: 40.7128, lon: -74.006 }
    }
}
```


#### `engine.calculateAspects(chart)` → `Aspect[]`

Detect all aspects within a natal chart.

```javascript
const aspects = engine.calculateAspects(chart);

for (const asp of aspects.slice(0, 5)) {
    console.log(`${asp.entity1.id} ${asp.aspectSymbol} ${asp.entity2.id} — orb: ${asp.orb.toFixed(2)}°`);
}
// → "TrueNode ☍ SouthNode — orb: 0.00°"
// → "Neptune □ Ascendant — orb: 0.01°"
// → "Jupiter ☌ Midheaven — orb: 0.03°"
```

Each `Aspect` object:
```javascript
{
    entity1: { type: 'body', id: 'Jupiter' },
    entity2: { type: 'angle', id: 'Midheaven' },
    aspectKey: 'Conjunction',       // Internal key
    aspectName: 'conjunct',         // Display name
    aspectSymbol: '☌',              // Unicode glyph
    angle: 0,                       // Exact aspect angle
    orb: 0.03,                      // Deviation from exact (degrees)
    intensity: 1.0,                 // Gaussian intensity (0–1)
    harmony: 0.5                    // Signed harmony (-1 to +1)
}
```

**Aspect types recognized:**

| Aspect | Angle | Orb | Harmony | Symbol |
|--------|-------|-----|---------|--------|
| Conjunction | 0° | ±8° | varies* | ☌ |
| Semi-sextile | 30° | ±2° | +0.25 | ⚺ |
| Semi-square | 45° | ±2° | −0.50 | ∠ |
| Sextile | 60° | ±6° | +0.50 | ⚹ |
| Quintile | 72° | ±2° | 0.00 | Q |
| Square | 90° | ±8° | −1.00 | □ |
| Trine | 120° | ±8° | +1.00 | △ |
| Sesquiquadrate | 135° | ±2° | −0.50 | ⚼ |
| Quincunx | 150° | ±2° | −0.50 | ⚻ |
| Opposition | 180° | ±8° | −1.00 | ☍ |

*Conjunction harmony depends on the natures of both bodies (benefic/neutral/malefic).

Sun and Moon receive a +2° orb bonus on major aspects (Conjunction, Sextile, Square, Trine, Opposition).

#### `engine.calculateSynastryAspects(chart1, chart2)` → `Aspect[]`

Detect all aspects between two people's charts.

```javascript
const chart2 = engine.calculateChart({ year: 1988, month: 3, day: 3, hour: 8, lat: 51.5, lon: -0.13 });
const synAspects = engine.calculateSynastryAspects(chart, chart2);
```

#### `engine.calculateCosmodyneScore(subjectChart, partnerChart)` → `ScoreResult`

Calculate a quantitative compatibility percentage.

```javascript
const result = engine.calculateCosmodyneScore(chart, chart2);
console.log(`Compatibility: ${result.score.toFixed(1)}%`);
console.log(result.report);  // Detailed text breakdown
```

Returns:
```javascript
{
    score: 42.5,            // Percentage (0–100%)
    rawCosmodynes: 1126.25, // Unscaled raw score
    report: "Total Cosmodynes: 1126.25 (Mapped: 42.5%)\n\n🟢  141.3 :: Saturn trine SouthNode...",
    aspects: [...]          // All synastry aspects used
}
```

#### `engine.calculateTransitChart(natalInput, transitTime)` → `{ natal, transit }`

Calculate current transits against a natal chart.

```javascript
const { natal, transit } = engine.calculateTransitChart(
    { year: 1990, month: 6, day: 15, hour: 18.5, lat: 40.71, lon: -74 },
    new Date()  // current moment
);
```

#### `engine.calculateSynastryCharts(person1, person2)` → `{ chart1, chart2 }`

Calculate charts with house overlays (each person's planets placed in the other's houses).

---

### Utility Functions

All importable directly:

```javascript
import {
    normalizeLon,     // Clamp angle to 0–360°
    getSignName,      // Longitude → sign name ('Taurus')
    getSignIndex,     // Longitude → sign index (0–11)
    getDegreeInSign,  // Longitude → degree within sign (0–30°)
    formatLongitude,  // Longitude → "29° 46' Taurus"
    getHouse,         // Longitude + cusps → house number (1–12)
    angularSeparation,// Two longitudes → shortest arc (0–180°)
    dateToDecimalHour // Date object → decimal UTC hours
} from './src/index.js';
```

### Constants

```javascript
import {
    BODIES,         // All 16 body definitions with SwissEph IDs and symbols
    ASPECT_TYPES,   // All 10 aspect definitions with angles, orbs, harmony
    ZODIAC_SIGNS,   // ['Aries', 'Taurus', ...]
    SIGN_GLYPHS,    // ['♈', '♉', ...]
    SE_SUN, SE_MOON, SE_MERCURY, // etc. — Swiss Ephemeris body constants
    CALC_FLAGS      // Pre-combined sidereal+speed+nonut flag set
} from './src/index.js';
```

---

## Celestial Bodies

The engine calculates **16 positions** per chart:

| # | Body | Source | Symbol |
|---|------|--------|--------|
| 1 | Sun | SwissEph | ☉ |
| 2 | Moon | SwissEph | ☽ |
| 3 | Mercury | SwissEph | ☿ |
| 4 | Venus | SwissEph | ♀ |
| 5 | Mars | SwissEph | ♂ |
| 6 | Jupiter | SwissEph | ♃ |
| 7 | Saturn | SwissEph | ♄ |
| 8 | Uranus | SwissEph | ♅ |
| 9 | Neptune | SwissEph | ♆ |
| 10 | Pluto | SwissEph | ♇ |
| 11 | True Node | SwissEph | ☊ |
| 12 | Lilith (Black Moon) | SwissEph | ⚸ |
| 13 | Chiron | SwissEph | ⚷ |
| 14 | South Node | Derived (Node + 180°) | ☋ |
| 15 | Part of Fortune | Derived (ASC/Sun/Moon) | ⊕ |
| 16 | Vertex | Derived (house angles) | Vx |

---

## Architecture

```
Your Application
  └── src/index.js                  (clean re-exports — your import target)
        ├── src/astro-engine.js     (AstroEngine class — all calculation logic)
        │     └── src/swisseph-bridge.js  (WASM wrapper — planets & ayanamsha)
        │           ├── CDN: swisseph-wasm  (Swiss Ephemeris WASM — planetary positions)
        │           └── src/sidereal-houses.js  (native Placidus — pure spherical trig)
        └── Utility functions & constants
```

### House Calculation: Native Sidereal Placidus

Javastro uses a **custom-built Placidus house calculator** (`sidereal-houses.js`) instead of the Swiss Ephemeris `houses()` function. This module computes house cusps from pure spherical trigonometry using only three physical inputs — local sidereal time, geographic latitude, and Earth's obliquity — with no tropical zodiac intermediary.

The computation pipeline:
1. **GMST** (Greenwich Mean Sidereal Time) — Earth's rotation angle vs. stars (IAU 1982)
2. **LST / RAMC** — Local Sidereal Time = GMST + observer longitude
3. **MC, ASC, Vertex** — Direct spherical trig from RAMC + obliquity + latitude
4. **Intermediate cusps** — Iterative Placidus trisection of diurnal/nocturnal semi-arcs
5. **Ayanamsha correction** — Single Fagan-Bradley subtraction applied uniformly

This architecture was chosen because the WASM build of `houses()` has a bug where `set_sid_mode()` corrupts the internal sidereal time calculation, producing cusps that are neither tropical nor sidereal. The native module eliminates this entire class of bugs and has been verified to within **2 arcminutes** of reference charts.

---

## Technical Notes

- **Precision**: Planetary positions use the Moshier semi-analytical backend — ~0.1 arcsecond (0.00003°). House cusps from the native Placidus module are verified to within 2 arcminutes of reference charts.
- **WASM Loading**: The Swiss Ephemeris WASM binary is loaded from jsDelivr CDN on first `init()`. It's cached by the browser after the first load. Only used for planetary positions and ayanamsha — houses are computed natively.
- **No Ephemeris Files**: The Moshier backend is purely mathematical — no external data files needed.
- **Date Range**: Accurate for dates from about 3000 BC to 3000 AD.
- **Time Input**: All times must be in UTC. The engine does not handle timezone conversion — that's your application's responsibility. The included demo has automatic timezone detection (lat/lon → IANA zone → historical UTC offset via `Intl.DateTimeFormat`, correctly handling DST for any date).
- **Sidereal Only**: This engine is configured for Fagan-Bradley sidereal. Tropical calculations would require modifying the bridge to skip sidereal mode and ayanamsha subtraction.

## Browser Support

Any browser with ES module and WebAssembly support (2018+):
- Chrome 61+
- Firefox 60+
- Safari 11+
- Edge 79+

## License

MIT — see [LICENSE](./LICENSE)

## Credits

- **Swiss Ephemeris** by Astrodienst AG — the gold standard for astronomical calculations
- **swisseph-wasm** by prolaxu — WebAssembly compilation of Swiss Ephemeris
- **Metamystic-X** (Rust) — original calculation engine Javastro was ported from
