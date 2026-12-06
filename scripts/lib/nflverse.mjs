/**
 * Shared helpers for the scripts that read nflverse releases.
 */

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { basename, join } from 'node:path'

export const GAMES_URL = 'https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv'
export const playerWeekUrl = (season) =>
  `https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_${season}.csv`

/** nflverse uses each franchise's code at the time; this app uses today's. */
const FRANCHISE = { OAK: 'LV', SD: 'LAC', STL: 'LA', JAX: 'JAC' }
export const team = (t) => FRANCHISE[t] || t

/** Blank and 'NA' are missing, not zero. */
export const num = (v) => (v == null || v === '' || v === 'NA' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
export const str = (v) => (v == null || v === '' || v === 'NA' ? null : v)

/** Quote-aware CSV parser — player names can contain commas. */
export function parseCSV(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else inQuotes = false
      } else field += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = [] }
    else if (c === '\r') { /* skip */ }
    else field += c
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  const header = rows[0] ?? []
  return rows.slice(1).filter((r) => r.length === header.length).map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]])))
}

/**
 * Fetch and parse a CSV. Set NFLVERSE_CACHE to a directory to keep
 * downloads between local runs (CI leaves it unset and always fetches).
 */
export async function fetchCSV(url, { optional = false } = {}) {
  const cacheDir = process.env.NFLVERSE_CACHE
  const cached = cacheDir ? join(cacheDir, basename(new URL(url).pathname)) : null
  if (cached && existsSync(cached)) return parseCSV(readFileSync(cached, 'utf8'))
  const res = await fetch(url)
  if (!res.ok) {
    if (optional && res.status === 404) return null
    throw new Error(`${url}: HTTP ${res.status}`)
  }
  const text = await res.text()
  if (cached) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cached, text) }
  return parseCSV(text)
}

/** Fetch and parse a gzipped CSV release asset (play-by-play). Same caching as fetchCSV. */
export async function fetchGzCSV(url, { optional = false } = {}) {
  const cacheDir = process.env.NFLVERSE_CACHE
  const cached = cacheDir ? join(cacheDir, basename(new URL(url).pathname)) : null
  let buf
  if (cached && existsSync(cached)) buf = readFileSync(cached)
  else {
    const res = await fetch(url)
    if (!res.ok) {
      if (optional && res.status === 404) return null
      throw new Error(`${url}: HTTP ${res.status}`)
    }
    buf = Buffer.from(await res.arrayBuffer())
    if (cached) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cached, buf) }
  }
  return parseCSV(gunzipSync(buf).toString('utf8'))
}

export const releaseUrl = (path) => `https://github.com/nflverse/nflverse-data/releases/download/${path}`

export function requireColumns(rows, cols, what) {
  for (const col of cols) if (!(col in (rows[0] ?? {}))) throw new Error(`${what} is missing expected column "${col}"`)
}

/** One games.csv row in the shape the app's libraries use. */
export function toGame(r) {
  return {
    season: Number(r.season),
    week: Number(r.week),
    date: r.gameday,
    kickoffTime: str(r.gametime),
    postseason: r.game_type !== 'REG',
    home: team(r.home_team),
    away: team(r.away_team),
    homeScore: num(r.home_score),
    awayScore: num(r.away_score),
    neutral: r.location === 'Neutral',
    homeRest: num(r.home_rest),
    awayRest: num(r.away_rest),
    spread: num(r.spread_line),
    total: num(r.total_line),
    homeML: num(r.home_moneyline),
    awayML: num(r.away_moneyline),
    homeSpreadOdds: num(r.home_spread_odds),
    awaySpreadOdds: num(r.away_spread_odds),
    overOdds: num(r.over_odds),
    underOdds: num(r.under_odds),
    homeQb: str(r.home_qb_name),
    awayQb: str(r.away_qb_name),
    homeCoach: str(r.home_coach),
    awayCoach: str(r.away_coach),
    roof: str(r.roof),
    wind: num(r.wind),
    temp: num(r.temp)
  }
}

export const GAME_COLUMNS = ['season', 'game_type', 'week', 'gameday', 'gametime', 'away_team', 'home_team', 'away_score', 'home_score',
  'location', 'away_rest', 'home_rest', 'spread_line', 'total_line', 'away_moneyline', 'home_moneyline', 'away_spread_odds',
  'home_spread_odds', 'over_odds', 'under_odds', 'away_qb_name', 'home_qb_name', 'away_coach', 'home_coach', 'roof', 'wind', 'temp']

/** nflverse kickoff times are Eastern; convert to UTC across daylight saving. */
export function easternToUtc(date, time) {
  const [y, m, d] = date.split('-').map(Number)
  const [hh, mm] = (time || '13:00').split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  })
  const p = Object.fromEntries(fmt.formatToParts(new Date(guess)).map((x) => [x.type, x.value]))
  const asEastern = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute)
  return new Date(guess - (asEastern - guess)).toISOString()
}
