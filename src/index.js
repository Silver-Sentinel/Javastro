/**
 * @module javastro
 * @description Javastro — Sidereal Astrology Calculation Engine
 * 
 * A complete, browser-ready astrological calculation library powered by
 * the Swiss Ephemeris (compiled to WebAssembly). Computes natal charts,
 * transits, synastry, aspects, and compatibility scores using the
 * Fagan-Bradley sidereal zodiac with Placidus house system.
 * 
 * **Quick Start:**
 * ```html
 * <script type="module">
 * import { AstroEngine } from './src/index.js';
 * 
 * const engine = new AstroEngine();
 * await engine.init();
 * 
 * const chart = engine.calculateChart({
 *     year: 1990, month: 6, day: 15,
 *     hour: 18.5,        // UTC decimal hours
 *     lat: 40.7128,      // north positive
 *     lon: -74.006       // west negative
 * });
 * 
 * console.log(chart.positions);
 * </script>
 * ```
 * 
 * **No build step required.** Works in any modern browser with ES module support.
 * Loads Swiss Ephemeris WASM automatically from CDN on first init().
 * 
 * @license MIT
 */

// ─── Primary API ─────────────────────────────────────────────────────────
// The AstroEngine class is the main entry point for all calculations.

export { AstroEngine } from './astro-engine.js';

// ─── Low-Level Bridge ────────────────────────────────────────────────────
// Direct access to Swiss Ephemeris WASM for advanced/custom calculations.

export { SwissEphBridge } from './swisseph-bridge.js';

// ─── Constants ───────────────────────────────────────────────────────────
// Swiss Ephemeris body IDs, flags, and preconfigured flag combinations.

export {
    SE_SUN, SE_MOON, SE_MERCURY, SE_VENUS, SE_MARS,
    SE_JUPITER, SE_SATURN, SE_URANUS, SE_NEPTUNE, SE_PLUTO,
    SE_TRUE_NODE, SE_MEAN_APOG, SE_CHIRON,
    SEFLG_SIDEREAL, SEFLG_SPEED, SEFLG_NONUT,
    SE_SIDM_FAGAN_BRADLEY, SE_GREG_CAL,
    CALC_FLAGS
} from './swisseph-bridge.js';

// ─── Data Definitions ────────────────────────────────────────────────────
// Body catalog, aspect types, zodiac signs, and display helpers.

export {
    BODIES, ASPECT_TYPES,
    ZODIAC_SIGNS, SIGN_GLYPHS
} from './astro-engine.js';

// ─── Native Sidereal House Calculator ────────────────────────────────────
// Pure trigonometry Placidus house computation — no WASM houses() dependency.

export {
    calcSiderealPlacidusHouses,
    calcGMST,
    calcObliquity,
    calcLST
} from './sidereal-houses.js';

// ─── Utility Functions ───────────────────────────────────────────────────
// Standalone helpers usable outside the engine (formatting, math, etc.)

export {
    normalizeLon,
    getSignName,
    getSignIndex,
    getDegreeInSign,
    formatLongitude,
    getHouse,
    angularSeparation,
    dateToDecimalHour
} from './astro-engine.js';
