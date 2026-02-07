/**
 * @module swisseph-bridge
 * @description Swiss Ephemeris WebAssembly Bridge
 * 
 * Thin abstraction layer over the swisseph-wasm CDN module that handles
 * WASM initialization and provides a clean, Promise-based API for
 * astronomical calculations.
 * 
 * This bridge isolates all WASM-specific format quirks (numeric-keyed
 * objects from calc_ut) so that the rest of the application never needs
 * to know about them.
 *
 * House cusps are calculated by a native sidereal Placidus module
 * (sidereal-houses.js) using pure spherical trigonometry — the WASM
 * houses() function is NOT used due to bugs in this build.
 * 
 * @example
 * import { SwissEphBridge, SE_SUN, SE_MOON } from './swisseph-bridge.js';
 * 
 * const bridge = new SwissEphBridge();
 * await bridge.init();
 * 
 * const jd = bridge.julday(1990, 6, 15, 18.5);
 * const sun = bridge.calcBody(jd, SE_SUN);
 * console.log(`Sun at ${sun.longitude}°`);
 * 
 * @see https://github.com/prolaxu/swisseph-wasm — Underlying WASM module
 * @see https://www.astro.com/swisseph/ — Swiss Ephemeris documentation
 * 
 * WASM Return Format Reference (discovered via runtime probing):
 * ──────────────────────────────────────────────────────────────
 *   calc_ut(jd, body, flags) → numeric-keyed object:
 *     { 0: longitude, 1: latitude, 2: distance,
 *       3: lonSpeed,  4: latSpeed, 5: distSpeed }
 *
 *   julday(y, m, d, h, cal) → number (Julian Day)
 *   get_ayanamsa_ut(jd) → number (ayanamsha in degrees)
 *
 *   houses() / houses_ex() / houses_ex2() → NOT USED
 *     (houses() is corrupted by set_sid_mode(); houses_ex/ex2 have
 *      charCodeAt bug. All house calculation is done natively in
 *      sidereal-houses.js using pure trigonometry.)
 */

// ═══════════════════════════════════════════════════════════════════════════
// NATIVE SIDEREAL HOUSE CALCULATOR
// ═══════════════════════════════════════════════════════════════════════════

import { calcSiderealPlacidusHouses } from './sidereal-houses.js';

// ═══════════════════════════════════════════════════════════════════════════
// SWISS EPHEMERIS CONSTANTS
// These mirror the C header values from swephexp.h
// ═══════════════════════════════════════════════════════════════════════════

// ─── Planetary Body IDs ──────────────────────────────────────────────────
//     Used with calcBody() to specify which celestial object to compute.

/** @constant {number} Sun — center of the solar system */
export const SE_SUN       = 0;
/** @constant {number} Moon — Earth's natural satellite */
export const SE_MOON      = 1;
/** @constant {number} Mercury — innermost planet */
export const SE_MERCURY   = 2;
/** @constant {number} Venus — second planet from Sun */
export const SE_VENUS     = 3;
/** @constant {number} Mars — fourth planet from Sun */
export const SE_MARS      = 4;
/** @constant {number} Jupiter — fifth planet, largest gas giant */
export const SE_JUPITER   = 5;
/** @constant {number} Saturn — sixth planet, ringed gas giant */
export const SE_SATURN    = 6;
/** @constant {number} Uranus — seventh planet, ice giant */
export const SE_URANUS    = 7;
/** @constant {number} Neptune — eighth planet, ice giant */
export const SE_NEPTUNE   = 8;
/** @constant {number} Pluto — dwarf planet in the Kuiper belt */
export const SE_PLUTO     = 9;
/** @constant {number} True (osculating) lunar node — where Moon crosses ecliptic northward */
export const SE_TRUE_NODE = 11;
/** @constant {number} Mean Black Moon Lilith — lunar apogee (mean position) */
export const SE_MEAN_APOG = 12;
/** @constant {number} Chiron — centaur orbiting between Saturn and Uranus */
export const SE_CHIRON    = 15;

// ─── Calculation Flags ───────────────────────────────────────────────────
//     Bitwise OR these together and pass to calcBody().

/** @constant {number} Use sidereal zodiac instead of tropical (0x10000) */
export const SEFLG_SIDEREAL = 65536;
/** @constant {number} Include daily speed in results — needed for retrograde detection (0x100) */
export const SEFLG_SPEED    = 256;
/** @constant {number} Suppress nutation — use mean equinox of date (0x400) */
export const SEFLG_NONUT    = 1024;

// ─── Sidereal Modes ─────────────────────────────────────────────────────

/** @constant {number} Fagan-Bradley ayanamsha — the standard Western sidereal system */
export const SE_SIDM_FAGAN_BRADLEY = 0;

// ─── Calendar Types ─────────────────────────────────────────────────────

/** @constant {number} Gregorian calendar (post-1582 dates) */
export const SE_GREG_CAL = 1;

// ─── Pre-combined Flag Set ──────────────────────────────────────────────

/**
 * @constant {number} Combined calculation flags for sidereal output with speed.
 * SEFLG_SIDEREAL | SEFLG_SPEED | SEFLG_NONUT = 66816
 *
 * SEFLG_SIDEREAL tells calc_ut() to apply the Fagan-Bradley ayanamsha
 * internally. This is safe now because we no longer use WASM houses()
 * (which was corrupted by set_sid_mode). House cusps are computed by
 * our native sidereal-houses.js module instead.
 */
export const CALC_FLAGS = SEFLG_SIDEREAL | SEFLG_SPEED | SEFLG_NONUT;


// ═══════════════════════════════════════════════════════════════════════════
// CDN SOURCE
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @constant {string} CDN URL for the Swiss Ephemeris WASM module.
 * This loads the entire Swiss Ephemeris C library compiled to WebAssembly,
 * including the Moshier semi-analytical backend which requires no external
 * ephemeris data files. Precision: ~0.1 arcseconds (0.00003°).
 */
const SWISSEPH_CDN = 'https://cdn.jsdelivr.net/gh/prolaxu/swisseph-wasm@main/src/swisseph.js';


// ═══════════════════════════════════════════════════════════════════════════
// BRIDGE CLASS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @class SwissEphBridge
 * @description Manages the SwissEph WASM lifecycle and provides clean methods
 * for Julian Day calculation, planetary position computation, and house/angle
 * determination. All WASM format quirks are handled internally.
 * 
 * @example
 * const bridge = new SwissEphBridge();
 * await bridge.init();   // loads WASM, sets Fagan-Bradley sidereal mode
 * 
 * const jd = bridge.julday(1990, 6, 15, 18.5);
 * const sun = bridge.calcBody(jd, SE_SUN);
 * const houses = bridge.calcHouses(jd, 40.7128, -74.006);
 */
export class SwissEphBridge {
    constructor() {
        /** @private {object|null} Internal reference to the WASM SwissEph instance */
        this._swe = null;
        /** @private {boolean} Tracks initialization state */
        this._ready = false;
    }

    /**
     * Load the SwissEph WASM module from CDN and configure it for sidereal calculations.
     * 
     * This method:
     * 1. Dynamically imports the WASM module via CDN
     * 2. Instantiates the SwissEph object (handles multiple export formats)
     * 3. Calls initSwissEph() if the WASM module requires explicit initialization
     * 4. Sets the sidereal mode to Fagan-Bradley (ayanamsha mode 0)
     * 
     * Must be called exactly once before any calculation methods.
     * Subsequent calls are safely ignored (idempotent).
     * 
     * @async
     * @returns {Promise<void>}
     * @throws {Error} If the CDN is unreachable or the WASM module fails to load
     */
    async init() {
        if (this._ready) return;

        // Dynamic import from CDN — works in all modern browsers
        const module = await import(SWISSEPH_CDN);

        // The WASM module may export its constructor in different ways
        const SwissEph = module.default || module.SwissEph || module;

        if (typeof SwissEph === 'function') {
            this._swe = new SwissEph();
        } else {
            this._swe = SwissEph;
        }

        // Some builds require an explicit async init step
        if (typeof this._swe.initSwissEph === 'function') {
            await this._swe.initSwissEph();
        }

        // Configure sidereal mode: Fagan-Bradley ayanamsha
        // This affects calc_ut() (returns sidereal positions directly) and
        // get_ayanamsa_ut() (returns the Fagan-Bradley ayanamsha value).
        // It does NOT affect house calculations because we use our native
        // sidereal Placidus calculator instead of the WASM houses() function.
        this._swe.set_sid_mode(SE_SIDM_FAGAN_BRADLEY, 0, 0);
        this._ready = true;
    }

    /**
     * Whether the bridge has been initialized and is ready for calculations.
     * @returns {boolean}
     */
    get ready() { return this._ready; }

    /**
     * Direct access to the underlying WASM SwissEph instance.
     * Use this for any SwissEph functions not wrapped by the bridge.
     * @returns {object|null} Raw WASM instance, or null if not initialized
     */
    get raw() { return this._swe; }


    // ═════════════════════════════════════════════════════════════════════
    // CORE CALCULATION METHODS
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Convert a calendar date/time to Julian Day number.
     * 
     * Julian Day is the continuous count of days since January 1, 4713 BC.
     * It is the standard time format for all astronomical calculations.
     * 
     * @param {number} year  — Full year (e.g. 1990, 2025)
     * @param {number} month — Month 1–12
     * @param {number} day   — Day 1–31
     * @param {number} hour  — Decimal hours in UTC (e.g. 14.5 = 2:30 PM UTC)
     * @returns {number} Julian Day number (e.g. 2448058.27083...)
     * 
     * @example
     * // June 15, 1990 at 6:30 PM UTC
     * const jd = bridge.julday(1990, 6, 15, 18.5);
     */
    julday(year, month, day, hour) {
        this._ensureReady();
        return this._swe.julday(year, month, day, hour, SE_GREG_CAL);
    }

    /**
     * Calculate a celestial body's position in sidereal ecliptic coordinates.
     * 
     * Returns the body's longitude (zodiacal position), latitude (distance
     * from ecliptic plane), distance from Earth, and daily speed. A negative
     * speed indicates retrograde motion.
     * 
     * Returns sidereal positions directly from calc_ut() via SEFLG_SIDEREAL
     * flag combined with set_sid_mode(Fagan-Bradley). No manual ayanamsha
     * subtraction needed for planetary positions.
     * 
     * @param {number} jd     — Julian Day number (from julday())
     * @param {number} bodyId — Swiss Ephemeris body constant (SE_SUN, SE_MOON, etc.)
     * @returns {{ longitude: number, latitude: number, distance: number, speed: number }}
     *   - longitude: Sidereal ecliptic longitude in degrees (0–360)
     *   - latitude: Ecliptic latitude in degrees
     *   - distance: Distance from Earth in AU
     *   - speed: Daily motion in degrees/day (negative = retrograde)
     * 
     * @throws {Error} If the body ID is invalid or calculation fails
     * 
     * @example
     * const sun = bridge.calcBody(jd, SE_SUN);
     * console.log(`Sun: ${sun.longitude.toFixed(4)}°, speed: ${sun.speed.toFixed(4)}°/day`);
     * if (sun.speed < 0) console.log('Sun is retrograde!'); // never happens for Sun
     */
    calcBody(jd, bodyId) {
        this._ensureReady();
        const result = this._swe.calc_ut(jd, bodyId, CALC_FLAGS);

        // calc_ut() returns sidereal positions directly (SEFLG_SIDEREAL
        // in CALC_FLAGS + set_sid_mode = Fagan-Bradley). No manual
        // ayanamsha subtraction needed.

        // Primary format: numeric-keyed object from calc_ut()
        if (result && typeof result[0] === 'number') {
            return {
                longitude: result[0],
                latitude:  result[1],
                distance:  result[2],
                speed:     result[3],
            };
        }
        // Fallback: named-key object (from calc() variant)
        if (result && typeof result.longitude === 'number') {
            return {
                longitude: result.longitude,
                latitude:  result.latitude,
                distance:  result.distance,
                speed:     result.longitudeSpeed || 0,
            };
        }
        throw new Error(`Unexpected calc_ut result for body ${bodyId}: ${JSON.stringify(result)}`);
    }

    /**
     * Calculate Placidus house cusps and primary angles (ASC, MC, Vertex)
     * in sidereal coordinates.
     *
     * Uses our NATIVE sidereal Placidus calculator (sidereal-houses.js)
     * built from pure spherical trigonometry. Does NOT use the WASM
     * houses() function, which has bugs in this build.
     *
     * The only WASM dependency is get_ayanamsa_ut() for the Fagan-Bradley
     * ayanamsha value (which is accurate and well-tested).
     *
     * @param {number} jd  — Julian Day number
     * @param {number} lat — Geographic latitude (north = positive)
     * @param {number} lon — Geographic longitude (east = positive, west = negative)
     * @returns {{ cusps: number[], ascendant: number, mc: number, vertex: number }}
     */
    calcHouses(jd, lat, lon) {
        this._ensureReady();
        const ayanamsha = this.getAyanamsha(jd);
        return calcSiderealPlacidusHouses(jd, lat, lon, ayanamsha);
    }

    /**
     * Get the Fagan-Bradley ayanamsha value for a given Julian Day.
     * 
     * The ayanamsha is the angular difference between the tropical and
     * sidereal zodiacs. For Fagan-Bradley, this is approximately 24° in
     * the current era, increasing by about 50" per year due to precession.
     * 
     * @param {number} jd — Julian Day number
     * @returns {number} Ayanamsha in degrees (e.g. ~24.042 for dates near 1990)
     */
    getAyanamsha(jd) {
        this._ensureReady();
        if (typeof this._swe.get_ayanamsa_ut === 'function') {
            return this._swe.get_ayanamsa_ut(jd);
        }
        if (typeof this._swe.get_ayanamsa === 'function') {
            return this._swe.get_ayanamsa(jd);
        }
        // Emergency fallback — should never be reached
        return 24.042;
    }


    // ═════════════════════════════════════════════════════════════════════
    // INTERNAL HELPERS
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Normalize an angle to the 0–360° range.
     * @private
     * @param {number} deg — Angle in degrees (may be negative or > 360)
     * @returns {number} Equivalent angle in 0–359.999...° range
     */
    _normalize(deg) {
        let r = deg % 360;
        if (r < 0) r += 360;
        return r;
    }

    /**
     * Guard that throws if the bridge hasn't been initialized.
     * @private
     * @throws {Error} If init() hasn't been called
     */
    _ensureReady() {
        if (!this._ready) {
            throw new Error('SwissEphBridge not initialized. Call await bridge.init() first.');
        }
    }
}
