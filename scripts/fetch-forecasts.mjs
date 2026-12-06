/**
 * fetch-forecasts.mjs — kickoff forecasts for the coming week's games, and
 * a forward test of the strong-wind under angle.
 *
 * 1. For every game in the next eight days at an outdoor or retractable-
 *    roof stadium, Open-Meteo's forecast for the hour of kickoff (one
 *    batched request). Written to game-forecasts.json; the app uses it
 *    when a visitor's own forecast request fails (Open-Meteo rate-limits
 *    busy shared connections).
 *
 * 2. The wind angle, tested going forward. Replayed since 2008, games with
 *    15+ mph of GAME-TIME wind went under the closing total about 57% of
 *    the time (game-model.json windAngle) — but a bettor only has a
 *    forecast. So every open-air game whose kickoff forecast is 15+ mph is
 *    recorded as an alert in wind-alerts.json, refreshed each run until
 *    kickoff (the last forecast before kickoff is the one that counts),
 *    and graded against the real total once the game is final. That record
 *    is what says whether the angle holds up on forecasts.
 *
 * Sources: nflverse/nfldata games.csv (schedule, kickoff times, posted and
 * closing totals, scores); Open-Meteo (forecasts; free, no key).
 * Run daily. Usage: npm run forecasts
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES_URL, GAME_COLUMNS, fetchCSV, requireColumns, toGame, easternToUtc } from './lib/nflverse.mjs'
import { stadiumFor } from '../src/data/stadiums.js'
import { kickoffSummary } from '../src/data/providers/weatherProvider.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const FORECASTS = resolve(__dirname, '../src/data/generated/game-forecasts.json')
const ALERTS = resolve(__dirname, '../src/data/generated/wind-alerts.json')
export const WINDY_MPH = 15
const HORIZON_DAYS = 8

const key = (g) => `${g.season}|${g.date}|${g.away}@${g.home}`

async function forecastsFor(spots) {
  if (!spots.length) return []
  const params = new URLSearchParams({
    latitude: spots.map((s) => s.lat).join(','),
    longitude: spots.map((s) => s.lon).join(','),
    hourly: 'temperature_2m,precipitation_probability,precipitation,snowfall,wind_speed_10m,wind_gusts_10m,weather_code',
    temperature_unit: 'fahrenheit',
    wind_speed_unit: 'mph',
    precipitation_unit: 'inch',
    timezone: 'UTC',
    forecast_days: '16'
  })
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`)
  if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`)
  const json = await res.json()
  const list = Array.isArray(json) ? json : [json]
  return spots.map((s, i) => {
    const h = list[i]?.hourly
    if (!h?.time?.length) return null
    const target = new Date(s.kickoff).getTime()
    let best = -1
    let diff = Infinity
    h.time.forEach((t, j) => {
      const dd = Math.abs(new Date(`${t}Z`).getTime() - target)
      if (dd < diff) { diff = dd; best = j }
    })
    if (best < 0 || diff > 90 * 60e3) return null
    const n = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 10) / 10)
    // Same fields the app's own forecast request produces (gusts and
    // rain/snow totals across the game window included).
    const k = kickoffSummary(h, best)
    return {
      windMph: n(k.windMph), gustMph: n(k.gustMph), maxGustMph: n(k.maxGustMph), tempF: n(k.tempF),
      precipProbability: n(k.precipProbability), precipIn: k.precipIn, snowIn: k.snowIn,
      condition: k.condition, forecastFor: `${h.time[best]}Z`
    }
  })
}

const readJson = (path, fallback) => {
  if (!existsSync(path)) return fallback
  try { return JSON.parse(readFileSync(path, 'utf8')) } catch { return fallback }
}

async function main() {
  const rows = await fetchCSV(GAMES_URL)
  requireColumns(rows, GAME_COLUMNS, 'games.csv')
  const all = rows.map(toGame)
  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  // ---- 1. forecasts ----
  const upcoming = all
    .filter((g) => g.homeScore == null && !g.neutral)
    .map((g) => ({ ...g, kickoff: easternToUtc(g.date, g.kickoffTime) }))
    .filter((g) => {
      const t = new Date(g.kickoff).getTime()
      const roof = stadiumFor(g.home)?.roof
      return t > now && t < now + HORIZON_DAYS * 86400e3 && roof && roof !== 'dome'
    })
  const spots = upcoming.map((g) => ({ lat: stadiumFor(g.home).lat, lon: stadiumFor(g.home).lon, kickoff: g.kickoff }))
  let forecasts = []
  try {
    const weather = await forecastsFor(spots)
    forecasts = upcoming.map((g, i) => ({
      season: g.season, week: g.week, date: g.date, home: g.home, away: g.away, kickoff: g.kickoff,
      roof: stadiumFor(g.home).roof, total: g.total, ...(weather[i] ?? { windMph: null })
    }))
    writeFileSync(FORECASTS, JSON.stringify({
      generatedAt: nowIso,
      source: 'Open-Meteo kickoff forecasts at the home stadium; schedule from nflverse/nfldata games.csv',
      games: forecasts
    }) + '\n')
    console.log(`Wrote ${FORECASTS}: ${forecasts.length} open-air games, ${forecasts.filter((f) => f.windMph != null).length} with a forecast`)
  } catch (err) {
    // Keep yesterday's file (the data health panel shows its age) and still
    // grade any alerts whose games have finished.
    process.exitCode = 1
    console.error(`::warning::No forecasts this run (${err.message}); game-forecasts.json left as it was.`)
  }

  // ---- 2. wind alerts: record, refresh until kickoff, grade ----
  const state = readJson(ALERTS, { threshold: WINDY_MPH, alerts: {} })
  state.alerts ??= {}
  for (const f of forecasts) {
    if (stadiumFor(f.home)?.roof !== 'outdoor' || f.windMph == null) continue
    const k = key(f)
    if (f.windMph >= WINDY_MPH) {
      state.alerts[k] = { ...(state.alerts[k] ?? {}), season: f.season, week: f.week, date: f.date, home: f.home, away: f.away,
        kickoff: f.kickoff, forecastMph: f.windMph, forecastAt: nowIso, totalAtAlert: f.total }
    } else if (state.alerts[k] && !state.alerts[k].result) {
      // The latest pre-kickoff forecast is the one a bettor would act on;
      // a game that calmed down is no longer an alert.
      delete state.alerts[k]
    }
  }
  const finished = new Map(all.filter((g) => g.homeScore != null).map((g) => [key(g), g]))
  for (const [k, a] of Object.entries(state.alerts)) {
    const g = finished.get(k)
    if (!g || a.result) continue
    const points = g.homeScore + g.awayScore
    const vs = (line) => (line == null ? null : points < line ? 'under' : points > line ? 'over' : 'push')
    a.points = points
    a.closingTotal = g.total
    a.result = vs(g.total)
    a.resultAtAlert = vs(a.totalAtAlert)
    a.gameTimeWind = g.wind
  }
  const graded = Object.values(state.alerts).filter((a) => a.result)
  const count = (field) => ({
    under: graded.filter((a) => a[field] === 'under').length,
    over: graded.filter((a) => a[field] === 'over').length,
    push: graded.filter((a) => a[field] === 'push').length
  })
  state.threshold = WINDY_MPH
  state.summary = { graded: graded.length, vsClosing: count('result'), vsTotalAtAlert: count('resultAtAlert'), pending: Object.values(state.alerts).filter((a) => !a.result).length }
  state.generatedAt = nowIso
  state.source = 'Open-Meteo kickoff forecasts (last run before kickoff); totals and scores from nflverse/nfldata games.csv'
  writeFileSync(ALERTS, JSON.stringify(state, null, 1) + '\n')
  console.log(`Wind alerts: ${state.summary.pending} pending, ${graded.length} graded (vs closing total: ${JSON.stringify(state.summary.vsClosing)})`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
