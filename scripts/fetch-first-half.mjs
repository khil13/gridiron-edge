/**
 * fetch-first-half.mjs — how first halves relate to full-game lines, fitted
 * on every regular-season game since 2012.
 *
 * For each game, the halftime score (the last second-quarter play in
 * nflverse's play-by-play) is joined to nflverse/nfldata's closing spread
 * and total. From those:
 *
 *   - a first-half total is a fixed share of the full-game total, and a
 *     first-half margin a fixed share of the full-game margin (favourites
 *     build more of their lead before halftime than after). Both shares are
 *     fitted on the most recent RECENT_SEASONS seasons, with every season
 *     since 2012 alongside for comparison;
 *   - the real distribution of first-half outcomes, bucketed by the
 *     full-game line, so probabilities at a first-half line come from what
 *     actually happened — about 7% of first halves end tied, far more than
 *     a smooth curve would say, and 3 and 7 are key numbers here too;
 *   - whether teams that start fast keep starting fast: measured as how
 *     well a team's first-half results so far this season predict its next
 *     first half beyond the line. It is checked, and reported, rather than
 *     assumed.
 *
 * Writes src/data/generated/first-half.json. Run weekly.
 * Usage: npm run first-half
 */

import { writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, resolve, join, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { GAMES_URL, fetchCSV, releaseUrl } from './lib/nflverse.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/generated/first-half.json')
const FIRST_SEASON = 2012
export const RECENT_SEASONS = 5

/** Favourite's full-game spread buckets (points) and full-game total buckets. */
export const MARGIN_BUCKETS = [[0, 1.5], [2, 3.5], [4, 5.5], [6, 7.5], [8, 10], [10.5, 99]]
export const TOTAL_BUCKETS = [[0, 39], [39.5, 42], [42.5, 45], [45.5, 48], [48.5, 51], [51.5, 99]]

/** Quote-aware split of one CSV line (play descriptions contain commas). */
function splitLine(line) {
  const out = []
  let field = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { field += '"'; i++ } else q = false } else field += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(field); field = '' }
    else if (c !== '\r') field += c
  }
  out.push(field)
  return out
}

/** Halftime scores for one season's regular-season games, keyed by game_id. */
async function halftimeScores(season) {
  const url = releaseUrl(`pbp/play_by_play_${season}.csv.gz`)
  const cacheDir = process.env.NFLVERSE_CACHE
  const cached = cacheDir ? join(cacheDir, basename(new URL(url).pathname)) : null
  let buf
  if (cached && existsSync(cached)) buf = readFileSync(cached)
  else {
    const res = await fetch(url)
    if (res.status === 404) return null
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
    buf = Buffer.from(await res.arrayBuffer())
    if (cached) { mkdirSync(cacheDir, { recursive: true }); writeFileSync(cached, buf) }
  }
  // Only four columns are needed, so lines are split one at a time and
  // never held — a season's full play-by-play parsed into objects is
  // over a gigabyte.
  const text = gunzipSync(buf).toString('utf8')
  let pos = text.indexOf('\n')
  const header = splitLine(text.slice(0, pos))
  const ix = Object.fromEntries(['game_id', 'season_type', 'qtr', 'total_home_score', 'total_away_score'].map((c) => [c, header.indexOf(c)]))
  if (Object.values(ix).some((i) => i < 0)) throw new Error(`play_by_play_${season}: missing a needed column`)
  const out = {}
  while (pos < text.length - 1) {
    const next = text.indexOf('\n', pos + 1)
    const line = text.slice(pos + 1, next < 0 ? text.length : next)
    pos = next < 0 ? text.length : next
    if (!line) continue
    const r = splitLine(line)
    if (r[ix.season_type] !== 'REG') continue
    const qtr = Number(r[ix.qtr])
    if (!(qtr <= 2)) continue
    const h = Number(r[ix.total_home_score])
    const a = Number(r[ix.total_away_score])
    if (!Number.isFinite(h) || !Number.isFinite(a)) continue
    const o = (out[r[ix.game_id]] ??= { h: 0, a: 0 })
    o.h = Math.max(o.h, h)
    o.a = Math.max(o.a, a)
  }
  return out
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length
const sd = (a) => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / a.length) }
const round = (n, d = 4) => Math.round(n * 10 ** d) / 10 ** d
const throughOrigin = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0) / x.reduce((s, v) => s + v * v, 0)

/** Share-of-line fit with its standard error and the residual spread. */
function shareFit(x, y) {
  const k = throughOrigin(x, y)
  const resid = y.map((v, i) => v - k * x[i])
  const s = sd(resid)
  return { k: round(k), se: round(s / Math.sqrt(x.reduce((t, v) => t + v * v, 0))), sd: round(s, 2), n: x.length }
}

function correlation(pairs) {
  const mx = mean(pairs.map((p) => p[0]))
  const my = mean(pairs.map((p) => p[1]))
  let sxy = 0, sxx = 0, syy = 0
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2 }
  return sxy / Math.sqrt(sxx * syy)
}

const bucketOf = (buckets, v) => buckets.findIndex(([lo, hi]) => v >= lo - 0.01 && v <= hi + 0.01)

async function main() {
  const rows = await fetchCSV(GAMES_URL)
  const latest = Math.max(...rows.filter((r) => r.game_type === 'REG' && r.home_score !== 'NA' && r.home_score !== '').map((r) => Number(r.season)))
  const halves = {}
  for (let s = FIRST_SEASON; s <= latest; s++) {
    const h = await halftimeScores(s)
    if (h) Object.assign(halves, h)
    console.log(`${s}: ${h ? Object.keys(h).length : 0} games`)
  }

  const games = []
  for (const r of rows) {
    if (r.game_type !== 'REG' || !halves[r.game_id]) continue
    const num = (v) => (v == null || v === '' || v === 'NA' ? null : Number(v))
    const sp = num(r.spread_line)
    const tot = num(r.total_line)
    const hs = num(r.home_score)
    const as = num(r.away_score)
    if (sp == null || tot == null || hs == null || as == null) continue
    games.push({ season: Number(r.season), week: Number(r.week), home: r.home_team, away: r.away_team, sp, tot, hs, as, h1h: halves[r.game_id].h, h1a: halves[r.game_id].a })
  }
  if (games.length < 1000) throw new Error(`Only ${games.length} games joined — refusing to write a fit on that`)

  const recent = games.filter((g) => g.season > latest - RECENT_SEASONS)
  const fitsFor = (list) => ({
    margin: shareFit(list.map((g) => g.sp), list.map((g) => g.h1h - g.h1a)),
    total: shareFit(list.map((g) => g.tot), list.map((g) => g.h1h + g.h1a))
  })

  // Outcome distributions by full-game line. Margin from the favourite's
  // side (home on a pick'em), so both directions share one histogram.
  const marginBuckets = MARGIN_BUCKETS.map(([lo, hi]) => ({ lo, hi, n: 0, lineMean: 0, mean: 0, hist: {} }))
  const totalBuckets = TOTAL_BUCKETS.map(([lo, hi]) => ({ lo, hi, n: 0, lineMean: 0, mean: 0, hist: {} }))
  for (const g of games) {
    const favHome = g.sp >= 0
    const m = favHome ? g.h1h - g.h1a : g.h1a - g.h1h
    const mb = marginBuckets[bucketOf(MARGIN_BUCKETS, Math.abs(g.sp))]
    if (mb) { mb.n++; mb.lineMean += Math.abs(g.sp); mb.mean += m; mb.hist[m] = (mb.hist[m] ?? 0) + 1 }
    const t = g.h1h + g.h1a
    const tb = totalBuckets[bucketOf(TOTAL_BUCKETS, g.tot)]
    if (tb) { tb.n++; tb.lineMean += g.tot; tb.mean += t; tb.hist[t] = (tb.hist[t] ?? 0) + 1 }
  }
  for (const b of [...marginBuckets, ...totalBuckets]) { b.lineMean = round(b.lineMean / Math.max(1, b.n), 2); b.mean = round(b.mean / Math.max(1, b.n), 2) }

  // Do fast starters stay fast? A team's first-half result beyond the line,
  // relative to its full-game result beyond the line, averaged over its
  // earlier games this season (4+), against the same in its next game.
  const kM = fitsFor(games).margin.k
  const kT = fitsFor(games).total.k
  const hist = {}
  const startPairs = []
  const totalPairs = []
  for (const g of [...games].sort((a, b) => a.season - b.season || a.week - b.week)) {
    for (const side of ['home', 'away']) {
      const sign = side === 'home' ? 1 : -1
      const key = `${g.season}|${g[side]}`
      const prior = hist[key] ?? []
      const start = sign * (g.h1h - g.h1a) - kM * sign * g.sp - 0.5 * (sign * (g.hs - g.as) - sign * g.sp)
      const total = g.h1h + g.h1a - kT * g.tot
      if (prior.length >= 4) {
        startPairs.push([mean(prior.map((p) => p.start)), start])
        totalPairs.push([mean(prior.map((p) => p.total)), total])
      }
      ;(hist[key] = prior).push({ start, total })
    }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'nflverse play-by-play (halftime scores) and nflverse/nfldata games.csv (closing lines), regular season',
    seasons: [FIRST_SEASON, latest],
    games: games.length,
    recentSeasons: [latest - RECENT_SEASONS + 1, latest],
    // Used for projections: the recent seasons' shares.
    fit: fitsFor(recent),
    // Every season since FIRST_SEASON, for comparison.
    fitAll: fitsFor(games),
    tieRate: round(games.filter((g) => g.h1h === g.h1a).length / games.length, 3),
    marginBuckets,
    totalBuckets,
    teamTendency: {
      fastStartCorrelation: round(correlation(startPairs), 3),
      firstHalfTotalCorrelation: round(correlation(totalPairs), 3),
      n: startPairs.length
    }
  }
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  if (prev && JSON.stringify({ ...prev, generatedAt: null }) === JSON.stringify({ ...payload, generatedAt: null })) {
    console.log('first-half.json: unchanged')
    return
  }
  writeFileSync(OUT, JSON.stringify(payload) + '\n')
  const f = payload.fit
  console.log(`Wrote ${OUT}: ${games.length} games; recent fit margin ×${f.margin.k} (sd ${f.margin.sd}), total ×${f.total.k} (sd ${f.total.sd}); ties ${payload.tieRate}; fast-start persistence r=${payload.teamTendency.fastStartCorrelation}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
