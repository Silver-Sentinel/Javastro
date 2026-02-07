/**
 * @module sidereal-houses
 * @description Native Sidereal Placidus House Calculator
 *
 * Pure spherical trigonometry implementation that computes Placidus house
 * cusps directly from astronomical fundamentals — no tropical intermediary,
 * no dependency on Swiss Ephemeris houses() function.
 *
 * INPUTS (all physical/sidereal):
 *   1. Julian Day number (universal time reference)
 *   2. Geographic latitude (observer position)
 *   3. Geographic longitude (observer position)
 *   4. Fagan-Bradley ayanamsha (star-fixed reference offset)
 *
 * COMPUTATION PIPELINE:
 *   JD → Greenwich Mean Sidereal Time (Earth's rotation vs stars)
 *   GMST + longitude → Local Sidereal Time = RAMC
 *   RAMC + obliquity + latitude → MC, ASC, Vertex (spherical trig)
 *   Iterative trisection of diurnal/nocturnal semi-arcs → all 12 cusps
 *   Subtract ayanamsha once at the end → sidereal house cusps
 *
 * The tropical zodiac never enters the computation. The only place the
 * vernal equinox appears is as the conventional 0° origin for ecliptic
 * longitude, which is immediately corrected by the ayanamsha subtraction.
 *
 * @see Meeus, J. "Astronomical Algorithms" (2nd ed.) — Ch. 12, 13
 * @see Holden, R. "The Elements of House Division" — Placidus method
 */

// ═══════════════════════════════════════════════════════════════════════════
// CONSTANTS
// ═══════════════════════════════════════════════════════════════════════════

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

// ═══════════════════════════════════════════════════════════════════════════
// FUNDAMENTAL ASTRONOMICAL FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate the obliquity of the ecliptic (Earth's axial tilt).
 *
 * Uses the IAU 1980 formula. This is a physical measurement of Earth's
 * tilt relative to its orbital plane — purely astronomical, no zodiac involved.
 *
 * @param {number} jd — Julian Day number
 * @returns {number} Obliquity in degrees (≈23.44° in current era)
 */
export function calcObliquity(jd) {
    const T = (jd - 2451545.0) / 36525.0; // Julian centuries from J2000.0
    // IAU 1980 formula (arcseconds → degrees)
    const epsilonArcsec = 84381.448
        - 46.8150 * T
        - 0.00059 * T * T
        + 0.001813 * T * T * T;
    return epsilonArcsec / 3600.0;
}

/**
 * Calculate Greenwich Mean Sidereal Time.
 *
 * GMST measures Earth's rotation angle relative to the fixed stars.
 * This is inherently sidereal — it's literally "star time".
 *
 * Uses the IAU 1982 formula from Meeus, "Astronomical Algorithms" Ch. 12.
 *
 * @param {number} jd — Julian Day number (UT)
 * @returns {number} GMST in degrees (0–360)
 */
export function calcGMST(jd) {
    const T = (jd - 2451545.0) / 36525.0;
    // Meeus formula — gives GMST in degrees
    let gmst = 280.46061837
        + 360.98564736629 * (jd - 2451545.0)
        + 0.000387933 * T * T
        - T * T * T / 38710000.0;
    // Normalize to 0–360°
    gmst = gmst % 360;
    if (gmst < 0) gmst += 360;
    return gmst;
}

/**
 * Calculate Local Sidereal Time from GMST and observer longitude.
 *
 * LST = GMST + observer's longitude (east positive).
 * This equals the Right Ascension of the Meridian (RAMC) — the RA
 * currently crossing the observer's local meridian.
 *
 * @param {number} gmst — Greenwich Mean Sidereal Time in degrees
 * @param {number} lon  — Observer longitude in degrees (east = positive)
 * @returns {number} Local Sidereal Time / RAMC in degrees (0–360)
 */
export function calcLST(gmst, lon) {
    let lst = gmst + lon;
    lst = lst % 360;
    if (lst < 0) lst += 360;
    return lst;
}

// ═══════════════════════════════════════════════════════════════════════════
// COORDINATE CONVERSION HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Convert Right Ascension to ecliptic longitude (for points on the ecliptic).
 *
 * For any point with ecliptic latitude = 0 (which is true for all house
 * cusps by definition — they lie on the ecliptic plane):
 *   tan(λ) = tan(α) / cos(ε)
 *
 * @param {number} ra      — Right Ascension in degrees
 * @param {number} obliq   — Obliquity in degrees
 * @returns {number} Ecliptic longitude in degrees (0–360)
 */
function raToEclipticLon(ra, obliq) {
    const raRad = ra * DEG2RAD;
    const epsRad = obliq * DEG2RAD;
    let lon = Math.atan2(Math.sin(raRad), Math.cos(raRad) * Math.cos(epsRad)) * RAD2DEG;
    if (lon < 0) lon += 360;
    return lon;
}

/**
 * Calculate the declination of an ecliptic longitude (ecliptic latitude = 0).
 *   sin(δ) = sin(ε) × sin(λ)
 *
 * @param {number} lon   — Ecliptic longitude in degrees
 * @param {number} obliq — Obliquity in degrees
 * @returns {number} Declination in degrees (-90 to +90)
 */
function eclipticDeclination(lon, obliq) {
    const sinDec = Math.sin(obliq * DEG2RAD) * Math.sin(lon * DEG2RAD);
    return Math.asin(Math.max(-1, Math.min(1, sinDec))) * RAD2DEG;
}

/**
 * Calculate the Right Ascension of an ecliptic longitude (ecliptic latitude = 0).
 *   tan(α) = cos(ε) × tan(λ)
 *
 * Uses atan2 for correct quadrant handling.
 *
 * @param {number} lon   — Ecliptic longitude in degrees
 * @param {number} obliq — Obliquity in degrees
 * @returns {number} Right Ascension in degrees (0–360)
 */
function eclipticRA(lon, obliq) {
    const lonRad = lon * DEG2RAD;
    const epsRad = obliq * DEG2RAD;
    let ra = Math.atan2(Math.cos(epsRad) * Math.sin(lonRad), Math.cos(lonRad)) * RAD2DEG;
    if (ra < 0) ra += 360;
    return ra;
}

/**
 * Calculate the Diurnal Semi-Arc for a given declination and latitude.
 *
 * The DSA is half the time (in degrees) a point spends above the horizon.
 * For the Sun, DSA/15 gives half the daylight hours.
 *
 *   cos(DSA) = -tan(φ) × tan(δ)
 *
 * Returns 180° for circumpolar points (never set) and 0° for points
 * that never rise, handling edge cases at extreme latitudes.
 *
 * @param {number} dec — Declination in degrees
 * @param {number} lat — Geographic latitude in degrees
 * @returns {number} Diurnal semi-arc in degrees (0–180)
 */
function diurnalSemiArc(dec, lat) {
    const val = -Math.tan(lat * DEG2RAD) * Math.tan(dec * DEG2RAD);
    if (val <= -1) return 180; // Circumpolar — never sets
    if (val >= 1) return 0;    // Never rises
    return Math.acos(val) * RAD2DEG;
}

// ═══════════════════════════════════════════════════════════════════════════
// PRIMARY ANGLE CALCULATIONS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate the Midheaven (MC) — the ecliptic degree on the upper meridian.
 *
 * The MC is simply the ecliptic longitude corresponding to the RAMC:
 *   tan(MC) = tan(RAMC) / cos(ε)
 *
 * @param {number} ramc  — Right Ascension of MC in degrees
 * @param {number} obliq — Obliquity in degrees
 * @returns {number} MC ecliptic longitude in degrees (0–360)
 */
function calcMC(ramc, obliq) {
    return raToEclipticLon(ramc, obliq);
}

/**
 * Calculate the Ascendant (ASC) — the ecliptic degree rising on the eastern horizon.
 *
 * Standard formula from spherical astronomy (Meeus, "Astronomical Algorithms"):
 *   tan(ASC) = -cos(RAMC) / (sin(ε)×tan(φ) + cos(ε)×sin(RAMC))
 *
 * The atan2 call uses negated arguments to select the correct (eastern)
 * horizon point. Without negation, the formula gives the Descendant.
 *
 * @param {number} ramc  — Right Ascension of MC in degrees
 * @param {number} obliq — Obliquity in degrees
 * @param {number} lat   — Geographic latitude in degrees
 * @returns {number} ASC ecliptic longitude in degrees (0–360)
 */
function calcASC(ramc, obliq, lat) {
    const ramcRad = ramc * DEG2RAD;
    const epsRad = obliq * DEG2RAD;
    const latRad = lat * DEG2RAD;

    // Negate both arguments to select eastern horizon (ASC) not western (DSC)
    const y = -Math.cos(ramcRad);
    const x = Math.sin(epsRad) * Math.tan(latRad) + Math.cos(epsRad) * Math.sin(ramcRad);

    let asc = Math.atan2(y, x) * RAD2DEG;
    if (asc < 0) asc += 360;

    // atan2 can return the Descendant instead of the Ascendant (180° ambiguity).
    // Fix: The ASC must lie in the semicircle (MC, MC + 180°) going counterclockwise.
    const mc = calcMC(ramc, obliq);
    let check = asc - mc;
    if (check < 0) check += 360;
    if (check > 180) asc = normalize(asc + 180);

    return asc;
}

/**
 * Calculate the Vertex — the western intersection of the prime vertical
 * with the ecliptic. Computed as the ASC for the co-latitude at the
 * anti-RAMC (RAMC + 180°).
 *
 * @param {number} ramc  — Right Ascension of MC in degrees
 * @param {number} obliq — Obliquity in degrees
 * @param {number} lat   — Geographic latitude in degrees
 * @returns {number} Vertex ecliptic longitude in degrees (0–360)
 */
function calcVertex(ramc, obliq, lat) {
    const coLat = 90 - Math.abs(lat);
    const antiRAMC = (ramc + 180) % 360;
    return calcASC(antiRAMC, obliq, coLat);
}

// ═══════════════════════════════════════════════════════════════════════════
// PLACIDUS INTERMEDIATE CUSP SOLVER
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Normalize an angle to the 0–360° range.
 * @param {number} deg — Angle in degrees (may be negative or > 360)
 * @returns {number} Equivalent angle in 0–359.999...° range
 */
function normalize(deg) {
    let r = deg % 360;
    if (r < 0) r += 360;
    return r;
}

/**
 * Solve for one Placidus intermediate cusp via iteration.
 *
 * The Placidus system divides the diurnal and nocturnal semi-arcs
 * into thirds. Each intermediate cusp is the ecliptic point where
 * a specific fraction of its own semi-arc equals its meridian distance.
 *
 * Cusps 11 & 12 lie EAST of the upper meridian (between MC and ASC),
 * so their hour angle is negative (they haven't reached the meridian
 * going westward yet — they're still rising):
 *
 *   H = -(f × DSA)   →   RA = RAMC + f × DSA
 *
 * For cusps in the lower hemisphere (ASC → IC, houses 2 & 3):
 *   RA = RAMC + DSA + f × NSA
 *     = RAMC + DSA + f × (180 - DSA)
 *     = RAMC + (1-f)×DSA + 180f
 *
 * Parameterized uniformly as: RA = RAMC + fDsa × DSA + offset
 *
 *   Cusp 11: fDsa = 1/3,  offset = 0°
 *   Cusp 12: fDsa = 2/3,  offset = 0°
 *   Cusp 2:  fDsa = 2/3,  offset = 60°
 *   Cusp 3:  fDsa = 1/3,  offset = 120°
 *
 * Cusps 5–9 are derived by adding 180° to cusps 11–3 respectively.
 *
 * @param {number} ramc    — RAMC in degrees
 * @param {number} obliq   — Obliquity in degrees
 * @param {number} lat     — Geographic latitude in degrees
 * @param {number} fDsa    — DSA coefficient for this cusp
 * @param {number} offset  — Constant offset in degrees
 * @param {number} initial — Initial guess for ecliptic longitude
 * @returns {number} Cusp ecliptic longitude in degrees (0–360)
 */
function solvePlacidusCusp(ramc, obliq, lat, fDsa, offset, initial) {
    let lon = initial;

    for (let iter = 0; iter < 50; iter++) {
        const dec = eclipticDeclination(lon, obliq);
        const dsa = diurnalSemiArc(dec, lat);
        const targetRA = normalize(ramc + fDsa * dsa + offset);
        const newLon = raToEclipticLon(targetRA, obliq);

        // Check convergence (within ~0.36 arcseconds)
        let diff = Math.abs(newLon - lon);
        if (diff > 180) diff = 360 - diff;
        if (diff < 0.0001) return newLon;

        lon = newLon;
    }

    // If iteration doesn't converge (extreme latitude edge case),
    // return the last computed value
    return lon;
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN EXPORT: COMPLETE SIDEREAL PLACIDUS HOUSE CALCULATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate all 12 Placidus house cusps + angles in sidereal coordinates.
 *
 * This is a complete, self-contained house calculation using pure spherical
 * trigonometry. It does not call Swiss Ephemeris houses() at all.
 *
 * The computation is natively sidereal: all intermediate values are
 * astronomical (sidereal time, declination, semi-arcs), and the Fagan-
 * Bradley ayanamsha is applied exactly once at the end as a simple
 * rotational offset to align ecliptic longitudes with the star-fixed frame.
 *
 * @param {number} jd        — Julian Day number (UT)
 * @param {number} lat       — Geographic latitude (north = positive)
 * @param {number} lon       — Geographic longitude (east = positive)
 * @param {number} ayanamsha — Fagan-Bradley ayanamsha in degrees
 * @returns {{ cusps: number[], ascendant: number, mc: number, vertex: number }}
 *   All values are sidereal ecliptic longitudes in degrees (0–360).
 *   cusps[0] = House 1, cusps[1] = House 2, ..., cusps[11] = House 12.
 */
export function calcSiderealPlacidusHouses(jd, lat, lon, ayanamsha) {

    // ─── Step 1: Sidereal Time ────────────────────────────────────────
    // Earth's rotation angle relative to the stars.
    const gmst = calcGMST(jd);
    const ramc = calcLST(gmst, lon);   // = Local Sidereal Time = RAMC

    // ─── Step 2: Earth's Axial Tilt ───────────────────────────────────
    const obliq = calcObliquity(jd);

    // ─── Step 3: Primary Angles (tropical ecliptic longitude) ─────────
    // These formulas naturally produce longitudes measured from the
    // vernal equinox (tropical). The ayanamsha correction in Step 6
    // shifts them to the star-fixed sidereal frame.
    const mcTropical  = calcMC(ramc, obliq);
    const ascTropical = calcASC(ramc, obliq, lat);
    const vtxTropical = calcVertex(ramc, obliq, lat);

    // ─── Step 4: Placidus Intermediate Cusps ──────────────────────────
    // Iterative trisection of diurnal/nocturnal semi-arcs.
    // Initial guesses: equal-house positions (30° intervals from MC/ASC).
    const cusp11 = solvePlacidusCusp(ramc, obliq, lat, 1/3,   0, mcTropical + 30);
    const cusp12 = solvePlacidusCusp(ramc, obliq, lat, 2/3,   0, mcTropical + 60);
    const cusp2  = solvePlacidusCusp(ramc, obliq, lat, 2/3,  60, ascTropical + 30);
    const cusp3  = solvePlacidusCusp(ramc, obliq, lat, 1/3, 120, ascTropical + 60);

    // ─── Step 5: Derive Opposite Cusps ────────────────────────────────
    // In Placidus, opposite houses are always 180° apart.
    const icTropical  = normalize(mcTropical + 180);   // Cusp 4 = IC
    const cusp5  = normalize(cusp11 + 180);
    const cusp6  = normalize(cusp12 + 180);
    const dscTropical = normalize(ascTropical + 180);  // Cusp 7 = DSC
    const cusp8  = normalize(cusp2 + 180);
    const cusp9  = normalize(cusp3 + 180);

    // Assemble all 12 cusps in tropical ecliptic longitude
    const tropicalCusps = [
        ascTropical,   // House 1 (ASC)
        cusp2,         // House 2
        cusp3,         // House 3
        icTropical,    // House 4 (IC)
        cusp5,         // House 5
        cusp6,         // House 6
        dscTropical,   // House 7 (DSC)
        cusp8,         // House 8
        cusp9,         // House 9
        mcTropical,    // House 10 (MC)
        cusp11,        // House 11
        cusp12,        // House 12
    ];

    // ─── Step 6: Apply Fagan-Bradley Ayanamsha ────────────────────────
    // ONE subtraction, applied uniformly to all longitudes.
    // This rotates the entire coordinate grid from the equinox-based
    // origin to the star-fixed Fagan-Bradley origin (Spica = 29° Virgo).
    const cusps     = tropicalCusps.map(c => normalize(c - ayanamsha));
    const ascendant = normalize(ascTropical - ayanamsha);
    const mc        = normalize(mcTropical - ayanamsha);
    const vertex    = normalize(vtxTropical - ayanamsha);

    return { cusps, ascendant, mc, vertex };
}

