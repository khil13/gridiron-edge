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
 * Writes src/data/generated/posted-lines.json. Run daily; a run where only
 * the timestamp would change writes nothing.
 *
 * Usage: npm run posted-lines
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES_URL, GAME_COLUMNS, fetchCSV, requireColumns, toGame } from './lib/nflverse.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/generated/posted-lines.json')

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
