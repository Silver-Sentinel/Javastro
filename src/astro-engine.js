/**
 * @module astro-engine
 * @description Complete Astrological Calculation Engine
 * 
 * Ports all calculation logic from the Metamystic-X Rust codebase into
 * a clean, dependency-free JavaScript module. This is the primary API
 * that application code should interact with.
 * 
 * **Ported from Rust source files:**
 * - `chart.rs`   → Data structures, zodiac helpers, house power model
 * - `sweph.rs`   → Chart calculation pipeline (natal, transit, synastry)
 * - `aspects.rs`  → Aspect detection, Gaussian intensity, cosmodyne scoring
 * 
 * **Depends on:** `swisseph-bridge.js` (WASM bridge layer)
 * 
 * @example
 * import { AstroEngine } from './astro-engine.js';
 * 
 * const engine = new AstroEngine();
 * await engine.init();
 * 
 * // Calculate a natal chart
 * const chart = engine.calculateChart({
 *     year: 1990, month: 6, day: 15,
 *     hour: 18.5,        // 6:30 PM UTC
 *     lat: 40.7128,      // New York City
 *     lon: -74.006,
 *     name: 'Test Person'
 * });
 * 
 * // Get aspects
 * const aspects = engine.calculateAspects(chart);
 * 
 * // Synastry between two people
 * const person2 = engine.calculateChart({
 *     year: 1988, month: 3, day: 3, hour: 8.0,
 *     lat: 51.5074, lon: -0.1278
 * });
 * const score = engine.calculateCosmodyneScore(chart, person2);
 * console.log(`Compatibility: ${score.score.toFixed(1)}%`);
 */

import {
    SwissEphBridge,
    SE_SUN, SE_MOON, SE_MERCURY, SE_VENUS, SE_MARS,
    SE_JUPITER, SE_SATURN, SE_URANUS, SE_NEPTUNE, SE_PLUTO,
    SE_TRUE_NODE, SE_MEAN_APOG, SE_CHIRON
} from './swisseph-bridge.js';


// ═══════════════════════════════════════════════════════════════════════════
// SECTION 1: CONSTANTS & ENUMERATIONS
// Ported from: chart.rs (CelestialBody enum, AspectType enum, ZodiacSign)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * The 12 zodiac signs in order, starting from Aries (0° ecliptic).
 * Each sign spans exactly 30° of ecliptic longitude.
 * @constant {string[]}
 */
export const ZODIAC_SIGNS = [
    'Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo',
    'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'
];

/**
 * Unicode glyphs for each zodiac sign, indexed to match ZODIAC_SIGNS.
 * @constant {string[]}
 */
export const SIGN_GLYPHS = ['♈','♉','♊','♋','♌','♍','♎','♏','♐','♑','♒','♓'];

/**
 * Complete catalog of celestial bodies computed by the engine.
 * 
 * Each entry contains:
 * - `id`      — Unique string identifier used throughout the API
 * - `sweId`   — Swiss Ephemeris numeric constant (null for derived bodies)
 * - `symbol`  — Unicode astronomical symbol for display
 * - `derived` — Whether this body is calculated from other bodies (not directly from SwissEph)
 * 
 * **SwissEph bodies** (13): Computed directly via WASM calc_ut()
 * **Derived bodies** (3): Calculated from other positions:
 *   - SouthNode = TrueNode + 180°
 *   - Fortuna = ASC + Moon - Sun (day) or ASC + Sun - Moon (night)
 *   - Vertex = extracted from house calculation angles
 * 
 * @constant {Object.<string, {id: string, sweId: number|null, symbol: string, derived: boolean}>}
 */
export const BODIES = {
    Sun:       { id: 'Sun',       sweId: SE_SUN,       symbol: '☉', derived: false },
    Moon:      { id: 'Moon',      sweId: SE_MOON,      symbol: '☽', derived: false },
    Mercury:   { id: 'Mercury',   sweId: SE_MERCURY,   symbol: '☿', derived: false },
    Venus:     { id: 'Venus',     sweId: SE_VENUS,     symbol: '♀', derived: false },
    Mars:      { id: 'Mars',      sweId: SE_MARS,      symbol: '♂', derived: false },
    Jupiter:   { id: 'Jupiter',   sweId: SE_JUPITER,   symbol: '♃', derived: false },
    Saturn:    { id: 'Saturn',    sweId: SE_SATURN,     symbol: '♄', derived: false },
    Uranus:    { id: 'Uranus',    sweId: SE_URANUS,     symbol: '♅', derived: false },
    Neptune:   { id: 'Neptune',   sweId: SE_NEPTUNE,    symbol: '♆', derived: false },
    Pluto:     { id: 'Pluto',     sweId: SE_PLUTO,      symbol: '♇', derived: false },
    TrueNode:  { id: 'TrueNode',  sweId: SE_TRUE_NODE,  symbol: '☊', derived: false },
    Lilith:    { id: 'Lilith',    sweId: SE_MEAN_APOG,  symbol: '⚸', derived: false },
    Chiron:    { id: 'Chiron',    sweId: SE_CHIRON,      symbol: '⚷', derived: false },
    SouthNode: { id: 'SouthNode', sweId: null, symbol: '☋', derived: true },
    Fortuna:   { id: 'Fortuna',   sweId: null, symbol: '⊕', derived: true },
    Vertex:    { id: 'Vertex',    sweId: null, symbol: 'Vx', derived: true },
};

/** @private Bodies calculated directly via SwissEph (non-derived) */
const SWE_BODIES = Object.values(BODIES).filter(b => !b.derived);


// ─── Aspect Definitions ─────────────────────────────────────────────────
// Ported from: aspects.rs (AspectType enum, ASPECT_CONFIGS)

/**
 * All aspect types recognized by the engine with their geometric properties.
 * 
 * Each aspect is defined by:
 * - `angle`         — The exact angular separation that defines this aspect (in degrees)
 * - `baseOrb`       — Maximum allowed deviation from exact (in degrees) for detection
 * - `symbol`        — Unicode symbol for display
 * - `name`          — Human-readable name (past tense verb form for sentences)
 * - `harmonyCoeff`  — Base harmony value from -1.0 (challenging) to +1.0 (harmonious)
 *                     This is scaled by Gaussian intensity based on orb tightness.
 *                     A value of 0.0 means the aspect is considered neutral.
 * 
 * **Major aspects** (wide orbs ±8°): Conjunction, Sextile, Square, Trine, Opposition
 * **Minor aspects** (tight orbs ±2°): Semi-sextile, Semi-square, Quintile,
 *                                     Sesquiquadrate, Quincunx
 * 
 * Note: Conjunction harmony is special-cased at runtime based on the natures
 * of the two bodies involved (see _conjunctionHarmony method).
 * 
 * @constant {Object.<string, {angle:number, baseOrb:number, symbol:string, name:string, harmonyCoeff:number}>}
 */
export const ASPECT_TYPES = {
    Conjunction:     { angle:   0, baseOrb: 8, symbol: '☌', name: 'conjunct',        harmonyCoeff:  0.0 },
    SemiSextile:     { angle:  30, baseOrb: 2, symbol: '⚺', name: 'semi-sextile',    harmonyCoeff:  0.25 },
    SemiSquare:      { angle:  45, baseOrb: 2, symbol: '∠',  name: 'semi-square',     harmonyCoeff: -0.5 },
    Sextile:         { angle:  60, baseOrb: 6, symbol: '⚹', name: 'sextile',         harmonyCoeff:  0.5 },
    Quintile:        { angle:  72, baseOrb: 2, symbol: 'Q',  name: 'quintile',        harmonyCoeff:  0.0 },
    Square:          { angle:  90, baseOrb: 8, symbol: '□',  name: 'square',          harmonyCoeff: -1.0 },
    Trine:           { angle: 120, baseOrb: 8, symbol: '△',  name: 'trine',           harmonyCoeff:  1.0 },
    Sesquiquadrate:  { angle: 135, baseOrb: 2, symbol: '⚼', name: 'sesquiquadrate',  harmonyCoeff: -0.5 },
    Quincunx:        { angle: 150, baseOrb: 2, symbol: '⚻', name: 'quincunx',        harmonyCoeff: -0.5 },
    Opposition:      { angle: 180, baseOrb: 8, symbol: '☍', name: 'opposite',        harmonyCoeff: -1.0 },
};

/** @private Flat array of aspect definitions for iteration */
const ASPECT_LIST = Object.entries(ASPECT_TYPES).map(([key, val]) => ({ key, ...val }));

/**
 * @private Major aspects that grant the Sun/Moon an extra +2° orb bonus.
 * This reflects the astrological tradition that luminaries have stronger influence.
 */
const MAJOR_ASPECTS = new Set(['Conjunction', 'Opposition', 'Square', 'Trine', 'Sextile']);

// ─── Planetary Nature Classification ────────────────────────────────────
// Ported from: aspects.rs (PlanetaryNature enum)

/**
 * Classical astrological nature of each body — determines conjunction harmony.
 * 
 * - **Benefic**: Jupiter, Venus — traditionally favorable influences
 * - **Neutral**: Sun, Moon, Mercury, TrueNode, Fortuna, Vertex — context-dependent
 * - **Malefic**: Mars, Saturn, Uranus, Neptune, Pluto, SouthNode, Chiron, Lilith — challenging
 * 
 * When two bodies form a conjunction, their natures determine whether the
 * aspect is harmonious or challenging (see _conjunctionHarmony).
 * 
 * @constant {Object.<string, 'benefic'|'neutral'|'malefic'>}
 */
const PLANETARY_NATURE = {
    Jupiter: 'benefic', Venus: 'benefic',
    Sun: 'neutral', Moon: 'neutral', Mercury: 'neutral',
    TrueNode: 'neutral', Fortuna: 'neutral', Vertex: 'neutral',
    Mars: 'malefic', Saturn: 'malefic', Uranus: 'malefic',
    Neptune: 'malefic', Pluto: 'malefic', SouthNode: 'malefic',
    Chiron: 'malefic', Lilith: 'malefic',
};


// ═══════════════════════════════════════════════════════════════════════════
// SECTION 2: HELPER FUNCTIONS
// Ported from: chart.rs (ZodiacSign helpers, house determination)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Normalize any angle to the standard 0°–360° range.
 * Handles negative values and values exceeding 360°.
 * 
 * @param {number} deg — Angle in degrees (can be any real number)
 * @returns {number} Equivalent angle in 0°–359.999...° range
 * 
 * @example
 * normalizeLon(370)  // → 10
 * normalizeLon(-30)  // → 330
 * normalizeLon(720)  // → 0
 */
export function normalizeLon(deg) {
    let r = deg % 360;
    if (r < 0) r += 360;
    return r;
}

/**
 * Get the zodiac sign name for a given ecliptic longitude.
 * Each sign occupies 30° starting from Aries at 0°.
 * 
 * @param {number} lon — Ecliptic longitude in degrees (0–360)
 * @returns {string} Sign name (e.g. 'Aries', 'Taurus', ...)
 * 
 * @example
 * getSignName(45)   // → 'Taurus'   (45° ÷ 30° = sign index 1)
 * getSignName(270)  // → 'Capricorn' (270° ÷ 30° = sign index 9)
 */
export function getSignName(lon) {
    return ZODIAC_SIGNS[Math.floor(normalizeLon(lon) / 30) % 12];
}

/**
 * Get the zero-based sign index (0–11) for a given longitude.
 * Aries=0, Taurus=1, ... Pisces=11.
 * 
 * @param {number} lon — Ecliptic longitude in degrees
 * @returns {number} Sign index 0–11
 */
export function getSignIndex(lon) {
    return Math.floor(normalizeLon(lon) / 30) % 12;
}

/**
 * Get the degree within the current zodiac sign (0°–29.999°).
 * 
 * @param {number} lon — Ecliptic longitude in degrees
 * @returns {number} Degrees within the sign (0–29.999...)
 * 
 * @example
 * getDegreeInSign(45)  // → 15  (15° into Taurus)
 * getDegreeInSign(91)  // → 1   (1° into Cancer)
 */
export function getDegreeInSign(lon) {
    return normalizeLon(lon) % 30;
}

/**
 * Format an ecliptic longitude as a human-readable string.
 * 
 * @param {number} lon — Ecliptic longitude in degrees
 * @returns {string} Formatted string like "29° 46' Taurus"
 * 
 * @example
 * formatLongitude(59.783)  // → "29° 46' Taurus"
 * formatLongitude(169.088) // → "19° 5' Virgo"
 */
export function formatLongitude(lon) {
    const normalized = normalizeLon(lon);
    const sign = getSignName(normalized);
    const degInSign = getDegreeInSign(normalized);
    const deg = Math.floor(degInSign);
    const min = Math.floor((degInSign - deg) * 60);
    return `${deg}° ${min}' ${sign}`;
}

/**
 * Determine which Placidus house a given longitude falls in.
 * 
 * Houses are unequal divisions of the ecliptic. This function correctly
 * handles the wrap-around case where a house cusp crosses 0° Aries
 * (e.g., House 12 might span from 340° to 15°).
 * 
 * @param {number} longitude — Ecliptic longitude to locate (0–360)
 * @param {number[]} cusps   — Array of 12 house cusp longitudes [cusp1, ..., cusp12]
 * @returns {number} House number 1–12
 * 
 * @example
 * const houses = bridge.calcHouses(jd, lat, lon);
 * const sunHouse = getHouse(sunLongitude, houses.cusps); // → e.g. 9
 */
export function getHouse(longitude, cusps) {
    const lon = normalizeLon(longitude);
    for (let i = 0; i < 12; i++) {
        const current = cusps[i];
        const next = cusps[(i + 1) % 12];
        if (next > current) {
            // Normal case: house doesn't cross 0° Aries
            if (lon >= current && lon < next) return i + 1;
        } else {
            // Wrap-around case: house crosses 0° Aries
            if (lon >= current || lon < next) return i + 1;
        }
    }
    return 1; // Fallback (shouldn't normally be reached)
}

/**
 * Calculate the shortest angular separation between two ecliptic longitudes.
 * Always returns a value between 0° and 180°.
 * 
 * @param {number} lon1 — First longitude in degrees
 * @param {number} lon2 — Second longitude in degrees
 * @returns {number} Separation in degrees (0–180)
 * 
 * @example
 * angularSeparation(10, 350)  // → 20  (not 340)
 * angularSeparation(0, 180)   // → 180
 */
export function angularSeparation(lon1, lon2) {
    let diff = Math.abs(lon2 - lon1);
    if (diff > 180) diff = 360 - diff;
    return diff;
}

/**
 * Convert a JavaScript Date object to decimal hours in UTC.
 * Useful for converting user input timestamps to the hour format
 * expected by julday().
 * 
 * @param {Date} date — JavaScript Date object
 * @returns {number} Decimal hours (e.g. 14.5 for 2:30 PM UTC)
 * 
 * @example
 * const dt = new Date('1990-06-15T18:30:00Z');
 * dateToDecimalHour(dt) // → 18.5
 */
export function dateToDecimalHour(date) {
    return date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;
}


// ═══════════════════════════════════════════════════════════════════════════
// SECTION 3: ASTRO ENGINE CLASS
// Ported from: sweph.rs (calculate_chart, calculate_transit_chart,
//              calculate_synastry_charts) and aspects.rs (all aspect logic)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @class AstroEngine
 * @description The primary API for all astrological calculations.
 * 
 * Provides methods for:
 * - **Natal charts**: Full planetary positions, house cusps, angles, derived points
 * - **Transit charts**: Current planet positions against a natal chart's houses
 * - **Synastry**: Two-person chart comparison with house overlays
 * - **Aspects**: Detect geometric relationships between planets (natal or cross-chart)
 * - **Cosmodyne scoring**: Quantitative compatibility scoring between two charts
 * 
 * All calculations use the sidereal zodiac (Fagan-Bradley ayanamsha) with
 * Placidus house system, matching the Metamystic-X Rust reference implementation.
 * 
 * @example
 * const engine = new AstroEngine();
 * await engine.init();  // loads Swiss Ephemeris WASM (~2 seconds first load)
 * 
 * const chart = engine.calculateChart({
 *     year: 1990, month: 6, day: 15,
 *     hour: 18.5,    // 6:30 PM UTC
 *     lat: 40.7128,  // NYC latitude
 *     lon: -74.006   // NYC longitude (west = negative)
 * });
 */
export class AstroEngine {
    constructor() {
        /** @private {SwissEphBridge} The underlying WASM bridge */
        this._bridge = new SwissEphBridge();
    }

    /**
     * Initialize the Swiss Ephemeris WASM backend.
     * Must be called once before any calculation methods.
     * 
     * @async
     * @returns {Promise<void>}
     * @throws {Error} If WASM module fails to load
     */
    async init() {
        await this._bridge.init();
    }

    /**
     * Whether the engine is initialized and ready for calculations.
     * @returns {boolean}
     */
    get ready() { return this._bridge.ready; }

    /**
     * Direct access to the underlying SwissEphBridge instance.
     * Use this for low-level calculations not covered by the engine API.
     * @returns {SwissEphBridge}
     */
    get bridge() { return this._bridge; }

    // ═════════════════════════════════════════════════════════════════════
    // NATAL CHART CALCULATION
    // Ported from: sweph.rs → calculate_chart()
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Calculate a complete natal chart with all planetary positions, house
     * cusps, angles, and derived points.
     * 
     * **Calculation pipeline** (matches Rust Metamystic-X exactly):
     * 1. Convert date/time to Julian Day number
     * 2. Calculate Placidus house cusps + angles (ASC, MC, Vertex) in sidereal coordinates
     * 3. Calculate 13 celestial body positions via Swiss Ephemeris WASM
     * 4. Derive South Node from True Node (TrueNode + 180°)
     * 5. Derive Part of Fortune using day/night formula:
     *    - Day birth (Sun in houses 7–12): Fortuna = ASC + Moon − Sun
     *    - Night birth (Sun in houses 1–6): Fortuna = ASC + Sun − Moon
     * 6. Extract Vertex from house angles
     * 7. Assign each body to its house
     * 
     * @param {Object} input — Birth data
     * @param {number} input.year    — Full year (e.g. 1990)
     * @param {number} input.month   — Month 1–12
     * @param {number} input.day     — Day 1–31
     * @param {number} input.hour    — Decimal hours in UTC (e.g. 18.5 = 6:30 PM UTC).
     *                                  **Important**: This must be UTC, not local time.
     *                                  Convert local time first: UTC = local + timezone offset.
     * @param {number} input.lat     — Geographic latitude (north positive, south negative)
     * @param {number} input.lon     — Geographic longitude (east positive, west negative)
     * @param {string} [input.name]  — Person's name (stored in chart metadata, not used in calculations)
     * @param {string} [input.gender] — Gender (stored in chart metadata, not used in calculations)
     * 
     * @returns {Chart} Complete chart object containing:
     *   - `positions`  — Array of body positions (longitude, sign, house, retrograde, etc.)
     *   - `angles`     — Array with Ascendant and Midheaven
     *   - `houses`     — House cusps array and system name
     *   - `meta`       — Metadata (name, Julian Day, day/night birth, original input)
     * 
     * @example
     * const chart = engine.calculateChart({
     *     year: 1990, month: 6, day: 15,
     *     hour: 18.5,        // 6:30 PM UTC (2:30 PM EDT)
     *     lat: 40.7128,      // NYC
     *     lon: -74.006
     * });
     * 
     * // Access Sun position
     * const sun = chart.positions.find(p => p.body === 'Sun');
     * console.log(`Sun: ${sun.sign} ${sun.degreeInSign.toFixed(0)}° (House ${sun.house})`);
     * // → "Sun: Taurus 29° (House 9)"
     */
    calculateChart(input) {
        this._ensureReady();

        const { year, month, day, hour, lat, lon, name, gender } = input;

        // Step 1: Julian Day — the universal astronomical time reference
        const jd = this._bridge.julday(year, month, day, hour);

        // Step 2: Normalize longitude to ±180° range (west = negative)
        let lonEast = lon;
        if (lonEast > 180) lonEast -= 360;
        else if (lonEast < -180) lonEast += 360;

        // Step 3: Houses and angles (sidereal Placidus)
        const houseData = this._bridge.calcHouses(jd, lat, lonEast);
        const cusps = houseData.cusps;
        const asc = normalizeLon(houseData.ascendant);
        const mc = normalizeLon(houseData.mc);
        const vertex = normalizeLon(houseData.vertex);

        // Step 4: Calculate all 13 SwissEph bodies
        const positions = [];
        let sunLon = 0, sunHouse = 1, moonLon = 0;

        for (const bodyDef of SWE_BODIES) {
            const raw = this._bridge.calcBody(jd, bodyDef.sweId);
            const longitude = normalizeLon(raw.longitude);
            const retrograde = raw.speed < 0;
            const house = getHouse(longitude, cusps);

            // Track Sun/Moon for Part of Fortune and day/night detection
            if (bodyDef.id === 'Sun') { sunLon = longitude; sunHouse = house; }
            if (bodyDef.id === 'Moon') { moonLon = longitude; }

            positions.push({
                body: bodyDef.id,
                longitude,
                retrograde,
                house,
                speed: raw.speed,
                sign: getSignName(longitude),
                degreeInSign: getDegreeInSign(longitude),
            });

            // Step 5: Derive South Node immediately after True Node
            if (bodyDef.id === 'TrueNode') {
                const southLon = normalizeLon(longitude + 180);
                positions.push({
                    body: 'SouthNode',
                    longitude: southLon,
                    retrograde,
                    house: getHouse(southLon, cusps),
                    speed: raw.speed,
                    sign: getSignName(southLon),
                    degreeInSign: getDegreeInSign(southLon),
                });
            }
        }

        // Step 6: Part of Fortune
        // Traditional formula switches based on whether birth occurred during day or night.
        // Day = Sun above horizon (houses 7–12), Night = Sun below (houses 1–6)
        const isDayBirth = sunHouse >= 7;
        const fortunaLon = isDayBirth
            ? normalizeLon(asc + moonLon - sunLon)
            : normalizeLon(asc + sunLon - moonLon);

        positions.push({
            body: 'Fortuna',
            longitude: fortunaLon,
            retrograde: false,
            house: getHouse(fortunaLon, cusps),
            speed: 0,
            sign: getSignName(fortunaLon),
            degreeInSign: getDegreeInSign(fortunaLon),
        });

        // Step 7: Vertex (already extracted from house calculation)
        positions.push({
            body: 'Vertex',
            longitude: vertex,
            retrograde: false,
            house: getHouse(vertex, cusps),
            speed: 0,
            sign: getSignName(vertex),
            degreeInSign: getDegreeInSign(vertex),
        });

        // Assemble the complete chart object
        return {
            positions,
            angles: [
                { angle: 'Ascendant', longitude: asc, sign: getSignName(asc), degreeInSign: getDegreeInSign(asc) },
                { angle: 'Midheaven', longitude: mc, sign: getSignName(mc), degreeInSign: getDegreeInSign(mc) },
            ],
            houses: {
                cusps,
                system: 'Placidus',
            },
            meta: {
                name: name || null,
                gender: gender || null,
                julianDay: jd,
                isDayBirth,
                input: { year, month, day, hour, lat, lon },
            },
        };
    }

    // ═════════════════════════════════════════════════════════════════════
    // TRANSIT CHART
    // Ported from: sweph.rs → calculate_transit_chart()
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Calculate transiting planet positions against a natal chart.
     * 
     * Transit planets are calculated for the transit time but placed
     * within the natal chart's house system, showing which life area
     * (house) each transiting planet is activating.
     * 
     * @param {Object} natalInput   — Birth data (same format as calculateChart input)
     * @param {Date|Object} transitTime — When to calculate transits for.
     *   Can be a JavaScript Date object or {year, month, day, hour} in UTC.
     * @returns {{ natal: Chart, transit: Chart }}
     *   - natal: The person's natal chart
     *   - transit: Current positions placed in natal houses
     * 
     * @example
     * const { natal, transit } = engine.calculateTransitChart(
     *     { year: 1990, month: 6, day: 15, hour: 18.5, lat: 40.71, lon: -74.0 },
     *     new Date()  // current transits
     * );
     */
    calculateTransitChart(natalInput, transitTime) {
        this._ensureReady();
        const natal = this.calculateChart(natalInput);

        let tYear, tMonth, tDay, tHour;
        if (transitTime instanceof Date) {
            tYear = transitTime.getUTCFullYear();
            tMonth = transitTime.getUTCMonth() + 1;
            tDay = transitTime.getUTCDate();
            tHour = dateToDecimalHour(transitTime);
        } else {
            ({ year: tYear, month: tMonth, day: tDay, hour: tHour } = transitTime);
        }

        const jd = this._bridge.julday(tYear, tMonth, tDay, tHour);

        // Calculate transiting positions using the NATAL house cusps
        const positions = [];
        for (const bodyDef of SWE_BODIES) {
            const raw = this._bridge.calcBody(jd, bodyDef.sweId);
            const longitude = normalizeLon(raw.longitude);
            const retrograde = raw.speed < 0;
            const house = getHouse(longitude, natal.houses.cusps);

            positions.push({
                body: bodyDef.id, longitude, retrograde, house,
                speed: raw.speed,
                sign: getSignName(longitude),
                degreeInSign: getDegreeInSign(longitude),
            });

            if (bodyDef.id === 'TrueNode') {
                const southLon = normalizeLon(longitude + 180);
                positions.push({
                    body: 'SouthNode', longitude: southLon, retrograde,
                    house: getHouse(southLon, natal.houses.cusps),
                    speed: raw.speed,
                    sign: getSignName(southLon),
                    degreeInSign: getDegreeInSign(southLon),
                });
            }
        }

        const transit = {
            positions,
            angles: natal.angles,
            houses: natal.houses,
            meta: { julianDay: jd, input: { year: tYear, month: tMonth, day: tDay, hour: tHour } },
        };

        return { natal, transit };
    }

    // ═════════════════════════════════════════════════════════════════════
    // SYNASTRY (TWO-PERSON CHART COMPARISON)
    // Ported from: sweph.rs → calculate_synastry_charts()
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Calculate synastry charts for two people.
     * 
     * Each person's planetary positions are recalculated to show which
     * house of the OTHER person they fall in. This reveals which life
     * areas one person activates for the other.
     * 
     * @param {Object} person1Input — Birth data for person 1
     * @param {Object} person2Input — Birth data for person 2
     * @returns {{ chart1: Chart, chart2: Chart }}
     *   - chart1: Person 1's planets in Person 2's houses
     *   - chart2: Person 2's planets in Person 1's houses
     * 
     * @example
     * const { chart1, chart2 } = engine.calculateSynastryCharts(person1, person2);
     * const sun1in2 = chart1.positions.find(p => p.body === 'Sun');
     * console.log(`Person 1's Sun falls in Person 2's House ${sun1in2.house}`);
     */
    calculateSynastryCharts(person1Input, person2Input) {
        this._ensureReady();
        const chart1 = this.calculateChart(person1Input);
        const chart2 = this.calculateChart(person2Input);

        // Person 1's planets → Person 2's houses
        const synChart1 = { ...chart1, positions: chart1.positions.map(pos => ({
            ...pos, house: getHouse(pos.longitude, chart2.houses.cusps),
        }))};

        // Person 2's planets → Person 1's houses
        const synChart2 = { ...chart2, positions: chart2.positions.map(pos => ({
            ...pos, house: getHouse(pos.longitude, chart1.houses.cusps),
        }))};

        return { chart1: synChart1, chart2: synChart2 };
    }

    // ═════════════════════════════════════════════════════════════════════
    // ASPECT CALCULATION
    // Ported from: aspects.rs → check_aspect(), calculate_aspects()
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Detect all aspects within a single natal chart.
     * 
     * Tests every unique pair of bodies and angles for geometric aspects.
     * Each detected aspect includes the orb (deviation from exact), a
     * Gaussian intensity score (how close to exact), and a harmony value
     * indicating whether the aspect is favorable or challenging.
     * 
     * **Gaussian intensity model** (from aspects.rs):
     *   intensity = exp(-orb² / (2σ²))  where σ = allowedOrb / 3
     *   This gives 100% at exact, ~60% at 1σ, ~11% at 2σ, ~1% at 3σ
     * 
     * **Luminary bonus**: Sun and Moon get +2° extra orb on major aspects
     * (Conjunction, Opposition, Square, Trine, Sextile), reflecting their
     * stronger influence in traditional astrology.
     * 
     * @param {Chart} chart — Chart from calculateChart()
     * @returns {Aspect[]} Array of aspect objects, sorted by orb (tightest first)
     * 
     * @example
     * const aspects = engine.calculateAspects(chart);
     * for (const asp of aspects.slice(0, 10)) {
     *     console.log(`${asp.entity1.id} ${asp.aspectSymbol} ${asp.entity2.id} (${asp.orb.toFixed(2)}°)`);
     * }
     */
    calculateAspects(chart) {
        const entities = this._chartToEntities(chart);
        const aspects = [];

        for (let i = 0; i < entities.length; i++) {
            for (let j = i + 1; j < entities.length; j++) {
                const asp = this._checkAspect(entities[i], entities[j]);
                if (asp) aspects.push(asp);
            }
        }

        aspects.sort((a, b) => a.orb - b.orb);
        return aspects;
    }

    /**
     * Detect all aspects between two charts (cross-chart / synastry aspects).
     * 
     * Unlike natal aspects which pair bodies within one chart, synastry
     * aspects pair every body in chart1 against every body in chart2.
     * 
     * @param {Chart} chart1 — First person's chart
     * @param {Chart} chart2 — Second person's chart
     * @returns {Aspect[]} Cross-chart aspects, sorted by orb (tightest first)
     * 
     * @example
     * const synAspects = engine.calculateSynastryAspects(chart1, chart2);
     * const trines = synAspects.filter(a => a.aspectKey === 'Trine' && a.harmony > 0.5);
     */
    calculateSynastryAspects(chart1, chart2) {
        const entities1 = this._chartToEntities(chart1);
        const entities2 = this._chartToEntities(chart2);
        const aspects = [];

        for (const e1 of entities1) {
            for (const e2 of entities2) {
                const asp = this._checkAspect(e1, e2);
                if (asp) aspects.push(asp);
            }
        }

        aspects.sort((a, b) => a.orb - b.orb);
        return aspects;
    }

    // ═════════════════════════════════════════════════════════════════════
    // COSMODYNE COMPATIBILITY SCORING
    // Ported from: aspects.rs → calculate_cosmodyne_score()
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Calculate a quantitative compatibility score between two people.
     * 
     * The cosmodyne system weighs each synastry aspect by:
     * 1. **Subject house power** — How prominent the aspected body is in the subject's chart
     *    - Angular houses (1, 4, 7, 10): power = 15 (strongest life areas)
     *    - Succedent houses (2, 5, 8, 11): power = 10 (supporting areas)
     *    - Cadent houses (3, 6, 9, 12): power = 5 (background areas)
     * 2. **Partner influence** — Fixed at 10.0 (the "Default Power Model" from Rust)
     * 3. **Aspect harmony** — The signed harmony value from aspect detection
     * 
     * **Formula**: dyne = subjectHousePower × 10.0 × aspectHarmony
     * **Total**: sum of all dynes, floored at 0
     * **Display**: mapped to 0–100% via: score = clamp(total / 26.5, 0, 100)
     * 
     * The 26.5 divisor was empirically calibrated in the Rust implementation
     * to distribute real-world scores across the 0–100% range.
     * 
     * @param {Chart} subjectChart — The person "receiving" aspects (house power comes from here)
     * @param {Chart} partnerChart — The person "sending" aspects
     * @returns {{ score: number, rawCosmodynes: number, report: string, aspects: Aspect[] }}
     *   - score: Percentage 0–100 (the headline compatibility number)
     *   - rawCosmodynes: Raw unscaled score (can be negative before flooring)
     *   - report: Human-readable text report with color-coded aspect breakdown
     *   - aspects: All synastry aspects used in scoring, sorted by harmony magnitude
     * 
     * @example
     * const result = engine.calculateCosmodyneScore(chart1, chart2);
     * console.log(`Compatibility: ${result.score.toFixed(1)}%`);
     * console.log(result.report);
     */
    calculateCosmodyneScore(subjectChart, partnerChart) {
        const aspects = this.calculateSynastryAspects(subjectChart, partnerChart);
        let totalCosmodynes = 0;
        const reportLines = [];

        // Sort by |harmony| so strongest aspects appear first in report
        const sorted = [...aspects].sort((a, b) =>
            Math.abs(b.harmony) - Math.abs(a.harmony)
        );

        for (const asp of sorted) {
            // Only score body→body aspects (skip angle-only pairings)
            const body1 = asp.entity1.type === 'body' ? asp.entity1.id : null;
            if (!body1) continue;

            // Look up the subject's house position for this body
            const subjectPos = subjectChart.positions.find(p => p.body === body1);
            const powerSubject = subjectPos ? this._housePower(subjectPos.house) : 5;

            // Partner power is always 10.0 (Default Power Model)
            const powerPartner = 10.0;

            const dyne = powerSubject * powerPartner * asp.harmony;
            totalCosmodynes += dyne;

            // Include significant aspects in the text report
            if (Math.abs(dyne) > 5.0) {
                const icon = dyne > 0 ? '🟢' : '🔴';
                reportLines.push(
                    `${icon} ${dyne.toFixed(1).padStart(6)} :: ${asp.entity1.id} ${asp.aspectName} ${asp.entity2.id} (${asp.orb.toFixed(1)}°) [Harmony: ${asp.harmony.toFixed(2)}]`
                );
            }
        }

        // Floor at 0 (negative total = 0%), scale to 0–100%
        const finalScore = Math.max(0, totalCosmodynes);
        const displayScore = Math.min(100, finalScore / 26.5);

        const header = `Total Cosmodynes: ${finalScore.toFixed(2)} (Mapped: ${displayScore.toFixed(1)}%)`;
        const report = `${header}\n\n${reportLines.join('\n')}`;

        return {
            score: displayScore,
            rawCosmodynes: finalScore,
            report,
            aspects: sorted,
        };
    }


    // ═════════════════════════════════════════════════════════════════════
    // INTERNAL / PRIVATE HELPERS
    // ═════════════════════════════════════════════════════════════════════

    /**
     * Convert a chart's positions and angles into a flat entity list
     * for aspect pair-checking.
     * 
     * @private
     * @param {Chart} chart
     * @returns {Array<{type: string, id: string, longitude: number}>}
     */
    _chartToEntities(chart) {
        const entities = [];

        for (const pos of chart.positions) {
            entities.push({ type: 'body', id: pos.body, longitude: pos.longitude });
        }
        for (const ang of chart.angles) {
            entities.push({ type: 'angle', id: ang.angle, longitude: ang.longitude });
        }

        return entities;
    }

    /**
     * Test whether two entities form a recognized aspect.
     * 
     * **Algorithm** (exact port of check_aspect() from aspects.rs):
     * 1. Calculate the shortest angular separation between the two entities
     * 2. For each of the 10 aspect types, check if the separation falls
     *    within the allowed orb (baseOrb, potentially +2° for luminaries)
     * 3. If within orb, compute Gaussian intensity based on closeness
     * 4. Determine harmony value (special-cased for conjunctions)
     * 5. Return the first matching aspect (aspects are checked in angular order)
     * 
     * @private
     * @param {{type: string, id: string, longitude: number}} entity1
     * @param {{type: string, id: string, longitude: number}} entity2
     * @returns {Aspect|null} The detected aspect, or null if no aspect exists
     */
    _checkAspect(entity1, entity2) {
        const separation = angularSeparation(entity1.longitude, entity2.longitude);

        for (const aspDef of ASPECT_LIST) {
            const actualOrb = Math.abs(separation - aspDef.angle);

            // Determine allowed orb (with possible luminary bonus)
            let allowedOrb = aspDef.baseOrb;
            if (MAJOR_ASPECTS.has(aspDef.key)) {
                const hasLuminary =
                    (entity1.type === 'body' && (entity1.id === 'Sun' || entity1.id === 'Moon')) ||
                    (entity2.type === 'body' && (entity2.id === 'Sun' || entity2.id === 'Moon'));
                if (hasLuminary) allowedOrb += 2;
            }

            if (actualOrb <= allowedOrb) {
                // Gaussian intensity: peaks at 1.0 for exact aspect, falls off with orb
                // σ = allowedOrb/3 means ~99.7% of the bell curve fits within the allowed orb
                const sigma = allowedOrb / 3;
                const intensity = Math.exp(-(actualOrb ** 2) / (2 * sigma ** 2));

                // Base harmony from aspect definition
                let harmony = aspDef.harmonyCoeff;

                // Conjunctions are special: harmony depends on the natures of both bodies
                if (aspDef.key === 'Conjunction') {
                    if (entity1.type === 'body' && entity2.type === 'body') {
                        harmony = this._conjunctionHarmony(entity1.id, entity2.id);
                    } else {
                        harmony = 0.5; // Body-angle conjunctions are mildly positive
                    }
                }

                return {
                    entity1: { type: entity1.type, id: entity1.id },
                    entity2: { type: entity2.type, id: entity2.id },
                    aspectKey: aspDef.key,
                    aspectName: aspDef.name,
                    aspectSymbol: aspDef.symbol,
                    angle: aspDef.angle,
                    orb: actualOrb,
                    intensity,
                    harmony: harmony * intensity, // Scale by closeness to exact
                };
            }
        }

        return null;
    }

    /**
     * Determine the harmony value for a conjunction based on planetary natures.
     * 
     * Conjunctions are the only aspect whose harmony varies by which bodies
     * are involved. The classical model:
     * 
     * | Body 1    | Body 2    | Harmony | Meaning                    |
     * |-----------|-----------|---------|----------------------------|
     * | Benefic   | Benefic   | +1.0    | Strongly positive          |
     * | Benefic   | Neutral   | +0.8    | Mostly positive             |
     * | Neutral   | Neutral   | +0.5    | Mildly positive             |
     * | Benefic   | Malefic   | -0.5    | Tension with some benefit   |
     * | Neutral   | Malefic   | -0.5    | Challenging influence        |
     * | Malefic   | Malefic   | -1.0    | Strongly challenging         |
     * 
     * @private
     * @param {string} body1Id — First body identifier
     * @param {string} body2Id — Second body identifier
     * @returns {number} Harmony coefficient from -1.0 to +1.0
     */
    _conjunctionHarmony(body1Id, body2Id) {
        const n1 = PLANETARY_NATURE[body1Id] || 'neutral';
        const n2 = PLANETARY_NATURE[body2Id] || 'neutral';

        if (n1 === 'benefic' && n2 === 'benefic') return 1.0;
        if ((n1 === 'benefic' && n2 === 'neutral') || (n1 === 'neutral' && n2 === 'benefic')) return 0.8;
        if (n1 === 'neutral' && n2 === 'neutral') return 0.5;
        if (n1 === 'malefic' && n2 === 'malefic') return -1.0;
        if (n1 === 'malefic' || n2 === 'malefic') return -0.5;
        return 0.0;
    }

    /**
     * Get the power multiplier for a given house number.
     * Used in cosmodyne scoring to weight aspects by house prominence.
     * 
     * Matches Chart::get_house_power() from chart.rs:
     * - **Angular** (1, 4, 7, 10): 15 — The four cardinal points of the chart
     * - **Succedent** (2, 5, 8, 11): 10 — Follow the angles, resource-oriented
     * - **Cadent** (3, 6, 9, 12): 5 — The least prominent houses
     * 
     * @private
     * @param {number} house — House number 1–12
     * @returns {number} Power value: 15, 10, or 5
     */
    _housePower(house) {
        if ([1, 4, 7, 10].includes(house)) return 15; // Angular
        if ([2, 5, 8, 11].includes(house)) return 10; // Succedent
        return 5; // Cadent
    }

    /**
     * @private Guard that throws if engine isn't initialized.
     * @throws {Error}
     */
    _ensureReady() {
        if (!this._bridge.ready) {
            throw new Error('AstroEngine not initialized. Call await engine.init() first.');
        }
    }
}
