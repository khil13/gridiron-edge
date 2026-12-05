/**
 * fetch-posted-lines.mjs — the real sportsbook lines nflverse posts for
 * games not yet played.
 *
 * nflverse's schedule file (nflverse/nfldata games.csv) carries each
 * upcoming game's spread, total, moneylines and the prices on both sides
 * once books have posted them (usually about a week ahead), plus each
 * side's projected starting quarterback. The app uses these instead of
 * simulated prices whenever no Odds API key is set (src/data/postedMarkets.js).
 *
 * Writes src/data/generated/posted-lines.json, and appends to
 * line-history.json a dated snapshot of every game's line whenever it
 * differs from the last one recorded — a real record of how each line
 * moved from the day it was first posted to the last run before kickoff
 * (the closing line, to within a day). Run daily; a run where only the
 * timestamp would change writes nothing.
 *
 * Usage: npm run posted-lines
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES_URL, GAME_COLUMNS, fetchCSV, requireColumns, toGame } from './lib/nflverse.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/generated/posted-lines.json')
const HISTORY = resolve(__dirname, '../src/data/generated/line-history.json')

/** One game's key in the history: season, teams and date. */
export const historyKey = (season, g) => `${season}|${g.date}|${g.away}@${g.home}`

function updateHistory(season, games, now) {
  let history = { season, games: {} }
  if (existsSync(HISTORY)) {
    try { history = JSON.parse(readFileSync(HISTORY, 'utf8')) } catch { /* start over */ }
  }
  // A new season starts a new history; last season's closing lines are in
  // games.csv anyway.
  if (history.season !== season) history = { season, games: {} }
  let changed = false
  // Finished games' closing lines are in games.csv for good; keeping them
  // here would only grow a file the app ships in its main bundle.
  const cutoff = new Date(Date.parse(now) - 3 * 86400e3).toISOString().slice(0, 10)
  for (const [key, entry] of Object.entries(history.games)) {
    if (entry.date < cutoff) { delete history.games[key]; changed = true }
  }
  for (const g of games) {
    if (g.spread == null && g.total == null) continue
    const key = historyKey(season, g)
    const entry = (history.games[key] ??= { home: g.home, away: g.away, date: g.date, snapshots: [] })
    const snap = { at: now, spread: g.spread, total: g.total, homeML: g.homeML, awayML: g.awayML }
    const last = entry.snapshots[entry.snapshots.length - 1]
    if (!last || last.spread !== snap.spread || last.total !== snap.total || last.homeML !== snap.homeML || last.awayML !== snap.awayML) {
      entry.snapshots.push(snap)
      changed = true
    }
  }
  if (changed) {
    writeFileSync(HISTORY, JSON.stringify({ ...history, generatedAt: now, source: 'Daily snapshots of nflverse/nfldata games.csv posted lines' }) + '\n')
    console.log(`Updated ${HISTORY}`)
  } else {
    console.log('line-history.json: no line moved')
  }
}

async function main() {
  const rows = await fetchCSV(GAMES_URL)
  requireColumns(rows, GAME_COLUMNS, 'games.csv')
  const all = rows.map(toGame)
  const upcoming = all.filter((g) => g.homeScore == null)
  const season = upcoming.length ? Math.max(...upcoming.map((g) => g.season)) : Math.max(...all.map((g) => g.season))
  const games = upcoming
    .filter((g) => g.season === season)
    .map((g) => ({
      week: g.week, date: g.date, time: g.kickoffTime, home: g.home, away: g.away, postseason: g.postseason,
      spread: g.spread, total: g.total, homeML: g.homeML, awayML: g.awayML,
      homeSpreadOdds: g.homeSpreadOdds, awaySpreadOdds: g.awaySpreadOdds, overOdds: g.overOdds, underOdds: g.underOdds,
      homeQb: g.homeQb, awayQb: g.awayQb
    }))
  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'nflverse/nfldata games.csv (lines as posted for upcoming games)',
    season,
    games
  }
  updateHistory(season, games, payload.generatedAt)

  if (existsSync(OUT)) {
    try {
      const old = JSON.parse(readFileSync(OUT, 'utf8'))
      if (JSON.stringify({ ...old, generatedAt: null }) === JSON.stringify({ ...payload, generatedAt: null })) {
        console.log('posted-lines.json: unchanged')
        return
      }
    } catch { /* rewrite */ }
  }
  mkdirSync(dirname(OUT), { recursive: true })
  writeFileSync(OUT, JSON.stringify(payload) + '\n')
  const posted = games.filter((g) => g.spread != null)
  console.log(`Wrote ${OUT}: ${games.length} upcoming games in ${season}, ${posted.length} with a posted line`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
