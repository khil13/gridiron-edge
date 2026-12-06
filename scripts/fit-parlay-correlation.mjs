/**
 * fit-parlay-correlation.mjs — how often same-game outcomes land together,
 * measured on every game with a closing line since 1999
 * (game-history.json, from fetch-division-history.mjs).
 *
 * A parlay's price multiplies its legs' prices as if they were
 * independent. Legs from the same game are not: a favourite covering
 * tends to come with more points scored, and a team that covers usually
 * won. For each spread size this records how often each combination of
 * favourite/underdog (against the spread, and straight up) and over/under
 * actually happened, so the slip can show the real joint rate beside the
 * independent one.
 *
 * Writes src/data/generated/parlay-correlation.json. No network.
 * Usage: npm run parlay-correlation
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { decodeHistory } from '../src/lib/divisional.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const GEN = resolve(__dirname, '../src/data/generated')
const OUT = resolve(GEN, 'parlay-correlation.json')

/** Favourite's closing spread, in points. */
export const SPREAD_BUCKETS = [[0.5, 3], [3.5, 7], [7.5, 99]]

function main() {
  const file = JSON.parse(readFileSync(resolve(GEN, 'game-history.json'), 'utf8'))
  const games = decodeHistory(file).filter((g) => g.spread != null && g.spread !== 0 && g.total != null && g.homeScore != null)
  const buckets = SPREAD_BUCKETS.map(([lo, hi]) => ({
    lo, hi, n: 0,
    // Against the spread × total: keys fav|dog then over|under (pushes left out).
    ats: { 'fav|over': 0, 'fav|under': 0, 'dog|over': 0, 'dog|under': 0 },
    // Straight up × total.
    su: { 'fav|over': 0, 'fav|under': 0, 'dog|over': 0, 'dog|under': 0 },
    // Straight up × against the spread, same team.
    suAts: { 'favWin|favCover': 0, 'favWin|dogCover': 0, 'dogWin|dogCover': 0 }
  }))
  for (const g of games) {
    const favHome = g.spread > 0 // nflverse: points the home team is favoured by
    const line = Math.abs(g.spread)
    const b = buckets.find((x) => line >= x.lo && line <= x.hi)
    if (!b) continue
    const favMargin = favHome ? g.homeScore - g.awayScore : g.awayScore - g.homeScore
    const pts = g.homeScore + g.awayScore
    const ats = favMargin - line
    const ou = pts - g.total
    b.n++
    if (ou !== 0) {
      const o = ou > 0 ? 'over' : 'under'
      if (ats !== 0) b.ats[`${ats > 0 ? 'fav' : 'dog'}|${o}`]++
      if (favMargin !== 0) b.su[`${favMargin > 0 ? 'fav' : 'dog'}|${o}`]++
    }
    if (favMargin !== 0 && ats !== 0) {
      if (favMargin > 0) b.suAts[`favWin|${ats > 0 ? 'favCover' : 'dogCover'}`]++
      else b.suAts['dogWin|dogCover']++
    }
  }
  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'Closing spreads and totals with final scores, every game since 1999 (game-history.json, from nflverse/nfldata games.csv)',
    from: games[0]?.season ?? null,
    through: file.throughDate ?? null,
    games: buckets.reduce((s, b) => s + b.n, 0),
    buckets
  }
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  if (prev && JSON.stringify({ ...prev, generatedAt: null }) === JSON.stringify({ ...payload, generatedAt: null })) {
    console.log('parlay-correlation.json: unchanged')
    return
  }
  writeFileSync(OUT, JSON.stringify(payload, null, 1) + '\n')
  console.log(`Wrote ${OUT}: ${payload.games} games`)
  for (const b of buckets) {
    const a = b.ats
    const n = a['fav|over'] + a['fav|under'] + a['dog|over'] + a['dog|under']
    const pf = (a['fav|over'] + a['fav|under']) / n
    const po = (a['fav|over'] + a['dog|over']) / n
    console.log(`  fav ${b.lo}-${b.hi}: n=${n} favCover ${(pf * 100).toFixed(1)}% over ${(po * 100).toFixed(1)}% fav+over ${(a['fav|over'] / n * 100).toFixed(1)}% vs ${(pf * po * 100).toFixed(1)}% independent`)
  }
}

main()
