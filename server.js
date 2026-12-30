'use strict';

require('dotenv').config();

const path = require('path');
const express = require('express');

const app = express();

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------
const PORT = Number.parseInt(process.env.PORT, 10) || 3000;
const AIRLABS_API_BASE = 'https://airlabs.co/api/v9';
const AIRLABS_API_KEY = (process.env.AIRLABS_API_KEY || '').trim();
const CACHE_TTL_MS = clampNumber(Number.parseInt(process.env.CACHE_TTL_MS, 10) || 15000, 5000, 300000);
const MAX_FLIGHTS = clampNumber(Number.parseInt(process.env.MAX_FLIGHTS, 10) || 500, 25, 2000);
const UPSTREAM_TIMEOUT_MS = 12000;
const FLIGHT_DETAIL_TTL_MS = 60 * 1000;
const REFERENCE_TTL_MS = 24 * 60 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const RATE_LIMIT_COOLDOWN_MS = 60 * 1000;
const MAX_CACHE_ENTRIES = 250;
const SERVER_START_TIME = Date.now();

const PLACEHOLDER_KEYS = new Set([
  '',
  'YOUR_API_KEY',
  'your_api_key',
  'YOUR_AIRLABS_API_KEY',
  'your_airlabs_api_key_here',
  'CHANGE_ME'
]);

// ---------------------------------------------------------------------------
// In-Memory Caches & Coalescing
// ---------------------------------------------------------------------------
const flightsCache = new Map();       // bboxKey -> { expiresAt, createdAt, payload }
const flightsInFlight = new Map();    // bboxKey -> Promise<payload>
const flightDetailCache = new Map();  // detailKey -> { expiresAt, data }
const airportCache = new Map();       // code -> { expiresAt, data }
const airlineCache = new Map();       // code -> { expiresAt, data }
let enrichmentCooldownUntil = 0;

function isApiKeyConfigured() {
  return !PLACEHOLDER_KEYS.has(AIRLABS_API_KEY);
}

function clampNumber(value, min, max) {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function toFiniteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function cleanString(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeLongitude(lng) {
  let normalized = ((lng + 180) % 360 + 360) % 360 - 180;
  // Preserve +180 when input is exactly +180
  if (normalized === -180 && lng > 0) normalized = 180;
  return normalized;
}

function pruneMapIfNeeded(map, maxEntries = MAX_CACHE_ENTRIES) {
  const now = Date.now();
  for (const [key, entry] of map.entries()) {
    if (entry && entry.expiresAt && entry.expiresAt <= now) {
      map.delete(key);
    }
  }
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function getCacheEntry(map, key) {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    map.delete(key);
    return null;
  }
  return entry;
}

function setCacheEntry(map, key, value, ttlMs) {
  pruneMapIfNeeded(map);
  const now = Date.now();
  map.set(key, {
    ...value,
    createdAt: now,
    expiresAt: now + ttlMs
  });
}

// ---------------------------------------------------------------------------
// Bounding-Box Validation & Date-Line Splitting
// ---------------------------------------------------------------------------
function parseAndValidateBbox(query) {
  const rawSouth = query.south;
  const rawWest = query.west;
  const rawNorth = query.north;
  const rawEast = query.east;

  if (
    rawSouth === undefined ||
    rawWest === undefined ||
    rawNorth === undefined ||
    rawEast === undefined
  ) {
    return {
      ok: false,
      message: 'Missing required bounding-box parameters: south, west, north, east.'
    };
  }

  const south = Number(rawSouth);
  const west = Number(rawWest);
  const north = Number(rawNorth);
  const east = Number(rawEast);

  if (
    !Number.isFinite(south) ||
    !Number.isFinite(west) ||
    !Number.isFinite(north) ||
    !Number.isFinite(east)
  ) {
    return {
      ok: false,
      message: 'Bounding-box parameters must be valid finite numbers.'
    };
  }

  if (south < -90 || south > 90 || north < -90 || north > 90) {
    return {
      ok: false,
      message: 'Latitude bounds (south, north) must be between -90 and 90.'
    };
  }

  if (south >= north) {
    return {
      ok: false,
      message: 'Parameter "south" must be strictly less than "north".'
    };
  }

  if (west < -540 || west > 540 || east < -540 || east > 540) {
    return {
      ok: false,
      message: 'Longitude bounds (west, east) are out of supported range.'
    };
  }

  const span = east - west;
  if (span <= 0) {
    // Allow explicit date-line crossing input where caller already normalized
    // e.g., west=170, east=-170
    const normWest = normalizeLongitude(west);
    const normEast = normalizeLongitude(east);
    if (normWest === normEast) {
      return {
        ok: false,
        message: 'Parameter "west" and "east" cannot describe a zero-width box.'
      };
    }
    return {
      ok: true,
      bbox: { south, west: normWest, north, east: normEast },
      segments: [
        { south, west: normWest, north, east: 180 },
        { south, west: -180, north, east: normEast }
      ],
      splitDateLine: true
    };
  }

  // Full world longitude span
  if (span >= 359.5) {
    return {
      ok: true,
      bbox: { south, west: -180, north, east: 180 },
      segments: [{ south, west: -180, north, east: 180 }],
      splitDateLine: false
    };
  }

  const normWest = normalizeLongitude(west);
  const normEast = normalizeLongitude(east);

  if (normWest > normEast) {
    // Crosses the International Date Line (+180 / -180)
    return {
      ok: true,
      bbox: { south, west: normWest, north, east: normEast },
      segments: [
        { south, west: normWest, north, east: 180 },
        { south, west: -180, north, east: normEast }
      ],
      splitDateLine: true
    };
  }

  return {
    ok: true,
    bbox: { south, west: normWest, north, east: normEast },
    segments: [{ south, west: normWest, north, east: normEast }],
    splitDateLine: false
  };
}

function makeBboxCacheKey(bbox) {
  // Round to 0.1 deg (~11 km) so tiny micro-pans hit cache efficiently
  const r = (n) => Number(n).toFixed(1);
  return `${r(bbox.south)},${r(bbox.west)},${r(bbox.north)},${r(bbox.east)}`;
}

// ---------------------------------------------------------------------------
// AirLabs API Client & Error Mapping
// ---------------------------------------------------------------------------
class ApiError extends Error {
  constructor(status, code, message, retryable = false) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

function mapAirLabsError(errObj) {
  const code = cleanString(errObj && errObj.code) || 'airlabs_error';
  const upstreamMsg = cleanString(errObj && errObj.message) || 'AirLabs API returned an error.';

  switch (code) {
    case 'unknown_api_key':
    case 'expired_api_key':
      return new ApiError(401, code, `AirLabs authentication failed: ${upstreamMsg}`, false);
    case 'minute_limit_exceeded':
    case 'hour_limit_exceeded':
      return new ApiError(429, code, `AirLabs rate limit reached: ${upstreamMsg}`, true);
    case 'month_limit_exceeded':
      return new ApiError(429, code, `AirLabs monthly quota exhausted: ${upstreamMsg}`, false);
    case 'wrong_params':
      return new ApiError(400, code, `Invalid AirLabs request parameters: ${upstreamMsg}`, false);
    case 'not_found':
      return new ApiError(404, code, upstreamMsg, false);
    case 'unknown_method':
      return new ApiError(502, code, `Unsupported AirLabs method: ${upstreamMsg}`, false);
    default:
      return new ApiError(502, code, upstreamMsg, true);
  }
}

async function fetchAirLabs(endpoint, params = {}) {
  if (!isApiKeyConfigured()) {
    throw new ApiError(
      503,
      'missing_api_key',
      'AIRLABS_API_KEY is not configured in .env. Add a valid AirLabs API key and restart the server.',
      false
    );
  }

  const url = new URL(`${AIRLABS_API_BASE}/${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  url.searchParams.set('api_key', AIRLABS_API_KEY);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  let response;
  try {
    response = await fetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timeout);
    if (err && err.name === 'AbortError') {
      throw new ApiError(504, 'upstream_timeout', 'AirLabs API request timed out.', true);
    }
    throw new ApiError(
      502,
      'upstream_network_error',
      'Unable to reach the AirLabs API. Check server network connectivity.',
      true
    );
  } finally {
    clearTimeout(timeout);
  }

  let body;
  try {
    body = await response.json();
  } catch (_err) {
    throw new ApiError(
      502,
      'invalid_upstream_json',
      `AirLabs API returned a non-JSON response (HTTP ${response.status}).`,
      true
    );
  }

  if (body && body.error) {
    const mapped = mapAirLabsError(body.error);
    if (mapped.status === 429) {
      enrichmentCooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
    }
    throw mapped;
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new ApiError(401, 'auth_failed', `AirLabs authentication failed (HTTP ${response.status}).`, false);
    }
    if (response.status === 429) {
      enrichmentCooldownUntil = Date.now() + RATE_LIMIT_COOLDOWN_MS;
      throw new ApiError(429, 'rate_limited', 'AirLabs rate limit exceeded (HTTP 429).', true);
    }
    throw new ApiError(
      502,
      'upstream_http_error',
      `AirLabs API responded with HTTP ${response.status}.`,
      response.status >= 500
    );
  }

  if (!body || !('response' in body)) {
    throw new ApiError(
      502,
      'invalid_upstream_payload',
      'AirLabs API response did not contain the expected "response" field.',
      true
    );
  }

  return body.response;
}

// ---------------------------------------------------------------------------
// Data Normalization
// ---------------------------------------------------------------------------
function normalizeHeading(value) {
  const num = toFiniteNumber(value);
  if (num === null) return null;
  const normalized = ((num % 360) + 360) % 360;
  return Math.round(normalized * 10) / 10;
}

function normalizeTimestampIso(rawUpdated, fallbackIso) {
  const num = toFiniteNumber(rawUpdated);
  if (num !== null && num > 0) {
    const ms = num > 1e12 ? num : num * 1000;
    const date = new Date(ms);
    if (Number.isFinite(date.getTime())) {
      return date.toISOString();
    }
  }
  return fallbackIso;
}

function normalizeStatus(rawStatus, altitudeM, speedKmh) {
  const lower = cleanString(rawStatus)?.toLowerCase() || null;
  if (lower === 'active' || lower === 'en-route' || lower === 'enroute' || lower === 'airborne') {
    return { status: 'en-route', rawStatus: lower, isAirborne: true };
  }
  if (lower === 'landed' || lower === 'scheduled' || lower === 'cancelled' || lower === 'diverted') {
    return { status: lower, rawStatus: lower, isAirborne: false };
  }
  if (lower === 'unknown') {
    const airborneGuess = (altitudeM !== null && altitudeM > 50) || (speedKmh !== null && speedKmh > 60);
    return { status: 'unknown', rawStatus: lower, isAirborne: airborneGuess };
  }
  // When /flights omits status, classify conservatively using telemetry only
  const hasAirborneTelemetry =
    (altitudeM !== null && altitudeM > 50) || (speedKmh !== null && speedKmh > 60);
  if (hasAirborneTelemetry) {
    return { status: 'en-route', rawStatus: lower, isAirborne: true };
  }
  if (altitudeM !== null || speedKmh !== null) {
    return { status: 'ground', rawStatus: lower, isAirborne: false };
  }
  return { status: 'unknown', rawStatus: lower, isAirborne: false };
}

function buildFlightId(raw) {
  const hex = cleanString(raw.hex)?.toUpperCase();
  if (hex) return `HEX:${hex}`;
  const reg = cleanString(raw.reg_number)?.toUpperCase();
  if (reg) return `REG:${reg}`;
  const fIcao = cleanString(raw.flight_icao)?.toUpperCase();
  if (fIcao) return `ICAO:${fIcao}`;
  const fIata = cleanString(raw.flight_iata)?.toUpperCase();
  if (fIata) return `IATA:${fIata}`;
  return null;
}

function normalizeFlight(raw, fetchedAtIso) {
  if (!raw || typeof raw !== 'object') return null;

  const lat = toFiniteNumber(raw.lat);
  const lng = toFiniteNumber(raw.lng);
  if (lat === null || lng === null || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return null;
  }

  const id = buildFlightId(raw);
  if (!id) return null;

  const altitudeM = toFiniteNumber(raw.alt);
  const speedKmh = toFiniteNumber(raw.speed);
  const verticalSpeedMs = toFiniteNumber(raw.v_speed);
  const heading = normalizeHeading(raw.dir);
  const { status, rawStatus, isAirborne } = normalizeStatus(raw.status, altitudeM, speedKmh);

  const hex = cleanString(raw.hex)?.toUpperCase() || null;
  const regNumber = cleanString(raw.reg_number)?.toUpperCase() || null;
  const flightIata = cleanString(raw.flight_iata)?.toUpperCase() || null;
  const flightIcao = cleanString(raw.flight_icao)?.toUpperCase() || null;
  const flightNumber =
    raw.flight_number !== null && raw.flight_number !== undefined
      ? cleanString(String(raw.flight_number))
      : null;
  const airlineIata = cleanString(raw.airline_iata)?.toUpperCase() || null;
  const airlineIcao = cleanString(raw.airline_icao)?.toUpperCase() || null;
  const airlineName = cleanString(raw.airline_name) || null;
  const depIata = cleanString(raw.dep_iata)?.toUpperCase() || null;
  const depIcao = cleanString(raw.dep_icao)?.toUpperCase() || null;
  const depName = cleanString(raw.dep_name) || null;
  const arrIata = cleanString(raw.arr_iata)?.toUpperCase() || null;
  const arrIcao = cleanString(raw.arr_icao)?.toUpperCase() || null;
  const arrName = cleanString(raw.arr_name) || null;
  const aircraftIcao = cleanString(raw.aircraft_icao)?.toUpperCase() || null;
  const flag = cleanString(raw.flag)?.toUpperCase() || null;
  const squawk =
    raw.squawk !== null && raw.squawk !== undefined ? cleanString(String(raw.squawk)) : null;

  const callsign = flightIcao || flightIata || regNumber || hex || id;
  const updatedAt = normalizeTimestampIso(raw.updated, fetchedAtIso);

  // Attach cached airline / airport metadata if already resolved in memory (zero extra API calls)
  const cachedAirline = airlineIata ? getCacheEntry(airlineCache, airlineIata)?.data : null;
  const cachedDep = depIata ? getCacheEntry(airportCache, depIata)?.data : null;
  const cachedArr = arrIata ? getCacheEntry(airportCache, arrIata)?.data : null;

  return {
    id,
    callsign,
    flightNumber,
    flightIata,
    flightIcao,
    airlineIata,
    airlineIcao,
    airlineName: airlineName || (cachedAirline ? cachedAirline.name : null),
    depIata,
    depIcao,
    depName: depName || (cachedDep ? cachedDep.name : null),
    depLat: cachedDep ? cachedDep.lat : null,
    depLng: cachedDep ? cachedDep.lng : null,
    arrIata,
    arrIcao,
    arrName: arrName || (cachedArr ? cachedArr.name : null),
    arrLat: cachedArr ? cachedArr.lat : null,
    arrLng: cachedArr ? cachedArr.lng : null,
    aircraftIcao,
    registration: regNumber,
    hex,
    flag,
    squawk,
    lat: Math.round(lat * 100000) / 100000,
    lng: Math.round(lng * 100000) / 100000,
    altitudeM: altitudeM !== null ? Math.round(altitudeM) : null,
    altitudeFt: altitudeM !== null ? Math.round(altitudeM * 3.28084) : null,
    speedKmh: speedKmh !== null ? Math.round(speedKmh) : null,
    speedKt: speedKmh !== null ? Math.round(speedKmh * 0.539957) : null,
    verticalSpeedMs: verticalSpeedMs !== null ? Math.round(verticalSpeedMs * 10) / 10 : null,
    verticalSpeedFpm: verticalSpeedMs !== null ? Math.round(verticalSpeedMs * 196.85) : null,
    heading,
    status,
    rawStatus,
    isAirborne,
    updatedAt,
    fetchedAt: fetchedAtIso
  };
}

function normalizeAirport(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const iata = cleanString(raw.iata_code)?.toUpperCase() || null;
  const icao = cleanString(raw.icao_code)?.toUpperCase() || null;
  const name = cleanString(raw.name) || null;
  const city = cleanString(raw.city) || null;
  const countryCode = cleanString(raw.country_code)?.toUpperCase() || null;
  const lat = toFiniteNumber(raw.lat);
  const lng = toFiniteNumber(raw.lng);
  if (!iata && !icao) return null;
  return {
    iata,
    icao,
    name,
    city,
    countryCode,
    lat: lat !== null && lat >= -90 && lat <= 90 ? lat : null,
    lng: lng !== null && lng >= -180 && lng <= 180 ? lng : null
  };
}

function normalizeAirline(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const iata = cleanString(raw.iata_code)?.toUpperCase() || null;
  const icao = cleanString(raw.icao_code)?.toUpperCase() || null;
  const name = cleanString(raw.name) || null;
  if (!iata && !icao) return null;
  return { iata, icao, name };
}

// ---------------------------------------------------------------------------
// Security Headers & Static Assets
// ---------------------------------------------------------------------------
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: 0,
  etag: true
}));

// ---------------------------------------------------------------------------
// API Endpoints
// ---------------------------------------------------------------------------

/**
 * GET /api/health
 * Reports server readiness without ever revealing secrets.
 */
app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    service: 'FlightRadar Lite',
    provider: 'AirLabs API v9',
    apiConfigured: isApiKeyConfigured(),
    cacheTtlMs: CACHE_TTL_MS,
    maxFlights: MAX_FLIGHTS,
    cacheStats: {
      flightsEntries: flightsCache.size,
      flightDetailEntries: flightDetailCache.size,
      airportEntries: airportCache.size,
      airlineEntries: airlineCache.size
    },
    enrichmentCooldownActive: Date.now() < enrichmentCooldownUntil,
    uptimeSeconds: Math.floor((Date.now() - SERVER_START_TIME) / 1000),
    timestamp: new Date().toISOString()
  });
});

/**
 * GET /api/flights?south=...&west=...&north=...&east=...
 * Fetches, validates, deduplicates, normalizes, and caches live AirLabs flights.
 */
app.get('/api/flights', async (req, res) => {
  const parsed = parseAndValidateBbox(req.query);
  if (!parsed.ok) {
    return res.status(400).json({
      error: {
        code: 'invalid_bbox',
        message: parsed.message,
        retryable: false
      }
    });
  }

  if (!isApiKeyConfigured()) {
    return res.status(503).json({
      error: {
        code: 'missing_api_key',
        message:
          'AIRLABS_API_KEY is not configured in .env. Add a valid AirLabs API key and restart the server.',
        retryable: false
      }
    });
  }

  const cacheKey = makeBboxCacheKey(parsed.bbox);
  const forceRefresh = req.query.force === '1' || req.query.force === 'true';

  if (!forceRefresh) {
    const cached = getCacheEntry(flightsCache, cacheKey);
    if (cached) {
      return res.json({
        meta: {
          ...cached.payload.meta,
          cached: true,
          cacheAgeMs: Date.now() - cached.createdAt
        },
        flights: cached.payload.flights
      });
    }
  }

  try {
    let flightPromise = flightsInFlight.get(cacheKey);
    if (!flightPromise) {
      flightPromise = (async () => {
        const fetchedAtIso = new Date().toISOString();
        const warnings = [];
        const rawSegments = await Promise.allSettled(
          parsed.segments.map((seg) => {
            const bboxStr = `${seg.south.toFixed(4)},${seg.west.toFixed(4)},${seg.north.toFixed(4)},${seg.east.toFixed(4)}`;
            return fetchAirLabs('flights', { bbox: bboxStr });
          })
        );

        const combinedRaw = [];
        let succeededCount = 0;
        let firstError = null;

        rawSegments.forEach((result, idx) => {
          if (result.status === 'fulfilled') {
            succeededCount += 1;
            if (Array.isArray(result.value)) {
              combinedRaw.push(...result.value);
            } else {
              warnings.push(`Segment ${idx + 1} returned a non-array response.`);
            }
          } else {
            const err = result.reason;
            if (err instanceof ApiError && err.code === 'not_found') {
              succeededCount += 1;
            } else {
              if (!firstError) firstError = err;
              warnings.push(`Segment ${idx + 1} failed: ${err && err.message ? err.message : 'Unknown error'}`);
            }
          }
        });

        if (succeededCount === 0 && firstError) {
          throw firstError;
        }

        const deduped = new Map();
        for (const item of combinedRaw) {
          const normalized = normalizeFlight(item, fetchedAtIso);
          if (!normalized) continue;
          const existing = deduped.get(normalized.id);
          if (!existing || normalized.updatedAt > existing.updatedAt) {
            deduped.set(normalized.id, normalized);
          }
        }

        let flights = Array.from(deduped.values());
        const rawCount = flights.length;
        let truncated = false;

        if (flights.length > MAX_FLIGHTS) {
          // Prioritize airborne flights with higher altitude so major traffic remains visible
          flights.sort((a, b) => {
            if (a.isAirborne !== b.isAirborne) return a.isAirborne ? -1 : 1;
            return (b.altitudeM ?? -1) - (a.altitudeM ?? -1);
          });
          flights = flights.slice(0, MAX_FLIGHTS);
          truncated = true;
          warnings.push(
            `Showing ${MAX_FLIGHTS} of ${rawCount} aircraft in this view. Zoom in for complete local traffic.`
          );
        }

        const payload = {
          meta: {
            source: 'airlabs',
            fetchedAt: fetchedAtIso,
            bbox: parsed.bbox,
            splitDateLine: parsed.splitDateLine,
            cached: false,
            cacheAgeMs: 0,
            cacheTtlMs: CACHE_TTL_MS,
            rawCount,
            returnedCount: flights.length,
            truncated,
            warnings
          },
          flights
        };

        setCacheEntry(flightsCache, cacheKey, { payload }, CACHE_TTL_MS);
        return payload;
      })().finally(() => {
        flightsInFlight.delete(cacheKey);
      });

      flightsInFlight.set(cacheKey, flightPromise);
    }

    const payload = await flightPromise;
    return res.json(payload);
  } catch (err) {
    if (err instanceof ApiError) {
      console.error(`[API /flights] ${err.code} (${err.status}): ${err.message}`);
      return res.status(err.status).json({
        error: {
          code: err.code,
          message: err.message,
          retryable: err.retryable
        }
      });
    }
    console.error('[API /flights] Unexpected error:', err);
    return res.status(500).json({
      error: {
        code: 'internal_error',
        message: 'Unexpected server error while fetching live flight data.',
        retryable: true
      }
    });
  }
});

/**
 * GET /api/flight?flight_icao=...&flight_iata=...
 * Optional on-demand enrichment for the selected flight (cached 60s).
 */
app.get('/api/flight', async (req, res) => {
  const flightIcao = cleanString(req.query.flight_icao)?.toUpperCase();
  const flightIata = cleanString(req.query.flight_iata)?.toUpperCase();

  if (!flightIcao && !flightIata) {
    return res.status(400).json({
      error: {
        code: 'missing_identifier',
        message: 'Provide flight_icao or flight_iata query parameter.'
      }
    });
  }

  if (!isApiKeyConfigured()) {
    return res.status(503).json({
      error: {
        code: 'missing_api_key',
        message: 'AIRLABS_API_KEY is not configured in .env.'
      }
    });
  }

  const cacheKey = flightIcao ? `ICAO:${flightIcao}` : `IATA:${flightIata}`;
  const cached = getCacheEntry(flightDetailCache, cacheKey);
  if (cached) {
    return res.json({ cached: true, flight: cached.data });
  }

  if (Date.now() < enrichmentCooldownUntil) {
    return res.status(429).json({
      error: {
        code: 'enrichment_cooldown',
        message: 'Temporarily pausing extra flight detail requests to respect API rate limits.',
        retryable: true
      }
    });
  }

  try {
    const params = flightIcao ? { flight_icao: flightIcao } : { flight_iata: flightIata };
    const raw = await fetchAirLabs('flight', params);

    if (!raw || typeof raw !== 'object') {
      setCacheEntry(flightDetailCache, cacheKey, { data: null }, NEGATIVE_CACHE_TTL_MS);
      return res.json({ cached: false, flight: null });
    }

    const detail = {
      flightIata: cleanString(raw.flight_iata)?.toUpperCase() || null,
      flightIcao: cleanString(raw.flight_icao)?.toUpperCase() || null,
      airlineName: cleanString(raw.airline_name) || null,
      airlineIata: cleanString(raw.airline_iata)?.toUpperCase() || null,
      airlineIcao: cleanString(raw.airline_icao)?.toUpperCase() || null,
      depIata: cleanString(raw.dep_iata)?.toUpperCase() || null,
      depIcao: cleanString(raw.dep_icao)?.toUpperCase() || null,
      depName: cleanString(raw.dep_name) || null,
      depCity: cleanString(raw.dep_city) || null,
      depTerminal: cleanString(raw.dep_terminal) || null,
      depGate: cleanString(raw.dep_gate) || null,
      depTime: cleanString(raw.dep_time) || null,
      depEstimated: cleanString(raw.dep_estimated) || null,
      arrIata: cleanString(raw.arr_iata)?.toUpperCase() || null,
      arrIcao: cleanString(raw.arr_icao)?.toUpperCase() || null,
      arrName: cleanString(raw.arr_name) || null,
      arrCity: cleanString(raw.arr_city) || null,
      arrTerminal: cleanString(raw.arr_terminal) || null,
      arrGate: cleanString(raw.arr_gate) || null,
      arrTime: cleanString(raw.arr_time) || null,
      arrEstimated: cleanString(raw.arr_estimated) || null,
      aircraftIcao: cleanString(raw.aircraft_icao)?.toUpperCase() || null,
      regNumber: cleanString(raw.reg_number)?.toUpperCase() || null,
      status: cleanString(raw.status)?.toLowerCase() || null,
      delayed: toFiniteNumber(raw.delayed),
      duration: toFiniteNumber(raw.duration)
    };

    setCacheEntry(flightDetailCache, cacheKey, { data: detail }, FLIGHT_DETAIL_TTL_MS);
    return res.json({ cached: false, flight: detail });
  } catch (err) {
    if (err instanceof ApiError && err.code === 'not_found') {
      setCacheEntry(flightDetailCache, cacheKey, { data: null }, NEGATIVE_CACHE_TTL_MS);
      return res.json({ cached: false, flight: null });
    }
    if (err instanceof ApiError) {
      console.error(`[API /flight] ${err.code} (${err.status}): ${err.message}`);
      return res.status(err.status).json({
        error: { code: err.code, message: err.message, retryable: err.retryable }
      });
    }
    console.error('[API /flight] Unexpected error:', err);
    return res.status(500).json({
      error: { code: 'internal_error', message: 'Failed to load flight details.' }
    });
  }
});

/**
 * GET /api/airports?codes=AMS,SIN
 * Heavily cached lookup (24h) for selected aircraft departure/arrival coordinates & names.
 */
app.get('/api/airports', async (req, res) => {
  const rawCodes = cleanString(req.query.codes);
  if (!rawCodes) {
    return res.status(400).json({
      error: { code: 'missing_codes', message: 'Provide comma-separated IATA airport codes.' }
    });
  }

  const codes = Array.from(
    new Set(
      rawCodes
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter((c) => /^[A-Z0-9]{3}$/.test(c))
    )
  ).slice(0, 4);

  if (codes.length === 0) {
    return res.json({ airports: {} });
  }

  const airports = {};
  const missing = [];

  for (const code of codes) {
    const cached = getCacheEntry(airportCache, code);
    if (cached) {
      if (cached.data) airports[code] = cached.data;
    } else {
      missing.push(code);
    }
  }

  if (missing.length > 0 && isApiKeyConfigured() && Date.now() >= enrichmentCooldownUntil) {
    await Promise.all(
      missing.map(async (code) => {
        try {
          const raw = await fetchAirLabs('airports', { iata_code: code });
          const first = Array.isArray(raw) ? raw[0] : null;
          const normalized = normalizeAirport(first);
          setCacheEntry(
            airportCache,
            code,
            { data: normalized },
            normalized ? REFERENCE_TTL_MS : NEGATIVE_CACHE_TTL_MS
          );
          if (normalized) airports[code] = normalized;
        } catch (err) {
          if (err instanceof ApiError && err.code === 'not_found') {
            setCacheEntry(airportCache, code, { data: null }, NEGATIVE_CACHE_TTL_MS);
          } else {
            console.warn(`[API /airports] Lookup skipped for ${code}: ${err.message}`);
          }
        }
      })
    );
  }

  return res.json({ airports });
});

/**
 * GET /api/airlines?code=SQ
 * Heavily cached lookup (24h) for selected aircraft airline name.
 */
app.get('/api/airlines', async (req, res) => {
  const code = cleanString(req.query.code)?.toUpperCase();
  if (!code || !/^[A-Z0-9]{2,3}$/.test(code)) {
    return res.status(400).json({
      error: { code: 'invalid_code', message: 'Provide a valid 2- or 3-character airline code.' }
    });
  }

  const cached = getCacheEntry(airlineCache, code);
  if (cached) {
    return res.json({ airline: cached.data, cached: true });
  }

  if (!isApiKeyConfigured() || Date.now() < enrichmentCooldownUntil) {
    return res.json({ airline: null, cached: false });
  }

  try {
    const param = code.length === 2 ? { iata_code: code } : { icao_code: code };
    const raw = await fetchAirLabs('airlines', param);
    const first = Array.isArray(raw) ? raw[0] : null;
    const normalized = normalizeAirline(first);
    setCacheEntry(
      airlineCache,
      code,
      { data: normalized },
      normalized ? REFERENCE_TTL_MS : NEGATIVE_CACHE_TTL_MS
    );
    return res.json({ airline: normalized, cached: false });
  } catch (err) {
    if (err instanceof ApiError && err.code === 'not_found') {
      setCacheEntry(airlineCache, code, { data: null }, NEGATIVE_CACHE_TTL_MS);
      return res.json({ airline: null, cached: false });
    }
    console.warn(`[API /airlines] Lookup skipped for ${code}: ${err.message}`);
    return res.json({ airline: null, cached: false });
  }
});

// Unknown API routes return clean JSON 404
app.use('/api', (_req, res) => {
  res.status(404).json({
    error: { code: 'not_found', message: 'API endpoint not found.' }
  });
});

// SPA fallback for root navigation
app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Global error handler
app.use((err, _req, res, _next) => {
  console.error('[Server] Unhandled error:', err);
  res.status(500).json({
    error: { code: 'internal_error', message: 'Internal server error.' }
  });
});

// Export app for verification/testing while still starting when executed directly
if (require.main === module) {
  app.listen(PORT, () => {
    console.log('');
    console.log('====================================================');
    console.log('  FlightRadar Lite Server');
    console.log('====================================================');
    console.log(`  URL:            http://localhost:${PORT}`);
    console.log(`  API Provider:   AirLabs API v9`);
    console.log(`  API Key Status: ${isApiKeyConfigured() ? 'Configured' : 'NOT CONFIGURED (set AIRLABS_API_KEY in .env)'}`);
    console.log(`  Cache TTL:      ${CACHE_TTL_MS} ms`);
    console.log(`  Max Flights:    ${MAX_FLIGHTS} per viewport`);
    console.log('====================================================');
    console.log('');
  });
}

module.exports = app;

