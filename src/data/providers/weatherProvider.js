/**
 * weatherProvider.js — real forecast data from Open-Meteo.
 *
 * Open-Meteo is free, keyless, and CORS-enabled, which matters here: this
 * app deploys as a static site with no backend, so any weather source has
 * to be callable straight from the browser. No API key means nothing to
 * leak in a client bundle either.
 *
 * Only ever called for outdoor/retractable-roof venues — see stadiums.js —
 * and only when a kickoff actually falls inside the forecast's real range,
 * never extrapolated past it.
 */

const FORECAST_BASE = 'https://api.open-meteo.com/v1/forecast'

/** Minimal WMO weather-code buckets — https://open-meteo.com/en/docs */
const WEATHER_CODES = {
  0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
  45: 'Fog', 48: 'Freezing fog',
  51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle',
  56: 'Freezing drizzle', 57: 'Freezing drizzle',
  61: 'Light rain', 63: 'Rain', 65: 'Heavy rain',
  66: 'Freezing rain', 67: 'Freezing rain',
  71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
  80: 'Light rain showers', 81: 'Rain showers', 82: 'Heavy rain showers',
  85: 'Snow showers', 86: 'Heavy snow showers',
  95: 'Thunderstorm', 96: 'Thunderstorm with hail', 99: 'Severe thunderstorm with hail'
}

export const describeWeatherCode = (code) => WEATHER_CODES[code] ?? null

const HOURLY = 'temperature_2m,precipitation_probability,precipitation,snowfall,wind_speed_10m,wind_gusts_10m,weather_code'

/** Hours a game covers, kickoff hour included, for gusts and precipitation totals. */
export const GAME_HOURS = 4

/**
 * The forecast at kickoff, plus what falls across the game: the strongest
 * gust and total rain/snow over the GAME_HOURS hours from kickoff.
 * Precipitation is in inches (precipitation_unit=inch also puts snowfall
 * in inches of snow).
 */
export function kickoffSummary(h, i) {
  const window = (key) => (h[key] ?? []).slice(i, i + GAME_HOURS).map(numOrNull).filter((v) => v != null)
  const sum = (arr) => (arr.length ? Math.round(arr.reduce((a, b) => a + b, 0) * 100) / 100 : null)
  const gusts = window('wind_gusts_10m')
  return {
    tempF: numOrNull(h.temperature_2m?.[i]),
    windMph: numOrNull(h.wind_speed_10m?.[i]),
    gustMph: numOrNull(h.wind_gusts_10m?.[i]),
    maxGustMph: gusts.length ? Math.max(...gusts) : null,
    precipProbability: numOrNull(h.precipitation_probability?.[i]),
    precipIn: sum(window('precipitation')),
    snowIn: sum(window('snowfall')),
    weatherCode: h.weather_code?.[i] ?? null,
    condition: describeWeatherCode(h.weather_code?.[i]),
    forecastFor: h.time[i],
    source: 'open-meteo'
  }
}

/**
 * @param {object} opts
 * @param {number} opts.lat
 * @param {number} opts.lon
 * @param {string} opts.kickoff  ISO timestamp
 * @returns {Promise<object|null>} null when the kickoff falls outside the
 *          forecast's real coverage — not an error, just nothing honest to
 *          show (a game next month has no real forecast yet)
 */
export async function fetchGameWeather({ lat, lon, kickoff, signal } = {}) {
  if (lat == null || lon == null || !kickoff) return null

  const params = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    hourly: HOURLY,
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'UTC',
    forecast_days: '16',
    past_days: '1'
  })

  const res = await fetch(`${FORECAST_BASE}?${params}`, { signal })
  if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`)
  const json = await res.json()

  const times = json?.hourly?.time
  if (!Array.isArray(times) || !times.length) throw new Error('Open-Meteo returned no hourly data')

  const target = new Date(kickoff).getTime()
  let bestIdx = -1
  let bestDiffMs = Infinity
  times.forEach((t, i) => {
    const diff = Math.abs(new Date(t).getTime() - target)
    if (diff < bestDiffMs) { bestDiffMs = diff; bestIdx = i }
  })
  if (bestIdx < 0) return null

  // Hourly data exists for every hour inside the requested window, so a
  // real match is always within an hour of the target. A gap bigger than
  // that means the kickoff is outside what Open-Meteo actually forecast —
  // showing the nearest point anyway would be passing off today's weather
  // as a forecast for a game weeks away.
  if (bestDiffMs > 90 * 60 * 1000) return null

  return kickoffSummary(json.hourly, bestIdx)
}

const numOrNull = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))

/**
 * Kickoff forecasts for many games in ONE request: Open-Meteo accepts a
 * list of coordinates, and one call per game trips its rate limit on a
 * full slate. Same matching rules as fetchGameWeather (a kickoff outside
 * the forecast window comes back null, never the nearest hour).
 *
 * @param {Array<{ key: string, lat: number, lon: number, kickoff: string }>} spots
 * @returns {Promise<Record<string, object|null>>} weather by key
 */
export async function fetchForecastsBatch(spots, { signal } = {}) {
  const list = (spots ?? []).filter((s) => s.lat != null && s.lon != null && s.kickoff)
  if (!list.length) return {}
  const params = new URLSearchParams({
    latitude: list.map((s) => s.lat).join(','),
    longitude: list.map((s) => s.lon).join(','),
    hourly: HOURLY,
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'UTC',
    forecast_days: '16',
    past_days: '1'
  })
  const res = await fetch(`${FORECAST_BASE}?${params}`, { signal })
  if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`)
  const json = await res.json()
  const results = Array.isArray(json) ? json : [json]
  const out = {}
  list.forEach((spot, i) => {
    const h = results[i]?.hourly
    const times = h?.time
    if (!Array.isArray(times) || !times.length) { out[spot.key] = null; return }
    const target = new Date(spot.kickoff).getTime()
    let best = -1
    let bestDiff = Infinity
    times.forEach((t, j) => {
      const d = Math.abs(new Date(t).getTime() - target)
      if (d < bestDiff) { bestDiff = d; best = j }
    })
    out[spot.key] = best < 0 || bestDiff > 90 * 60 * 1000 ? null : kickoffSummary(h, best)
  })
  return out
}
