/**
 * grade-games.mjs — how the game model does against the closing line, and
 * the fitted numbers for the quarterback and weather adjustments.
 *
 * 1. Replays every game since 2002 through the app's own model, walk-
 *    forward (src/lib/gameReplay.js).
 * 2. Fits, against what that base model missed:
 *      - quarterback value: in games where a team started someone other
 *        than its regular quarterback, how much the gap between the two
 *        quarterbacks' ratings (src/lib/qbValue.js) explains;
 *      - weather: dome or closed roof, and wind above 10 mph, on the total.
 * 3. Grades the base model and the full model (base plus the divisional,
 *    quarterback and weather adjustments) against nflverse's closing
 *    spreads, totals and moneylines, by how far the model was from the
 *    line. This is the track record the Card and the bet assessments show.
 * 4. Rates every quarterback who has played this season or last, for the
 *    live quarterback-out adjustment.
 *
 * Sources: nflverse/nfldata games.csv; nflverse weekly player stats.
 * Writes src/data/generated/game-model.json. Run weekly.
 *
 * The replay's adjustments use what the record shows happened (who
 * actually started, the game-time wind) where the live app has to use
 * the injury report and a forecast; the fitted coefficients are a few
 * numbers fitted on thousands of games, so grading with them in-sample
 * flatters the full model only slightly. Both are stated in the file.
 *
 * Usage: npm run game-model   (NFLVERSE_CACHE=dir keeps downloads between local runs)
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES_URL, GAME_COLUMNS, playerWeekUrl, fetchCSV, requireColumns, toGame, team, num } from './lib/nflverse.mjs'
import { replayModel, gradeAgainstLines, ols, qbChanged, primaryQb, PRIMARY_QB_WINDOW } from '../src/lib/gameReplay.js'
import { QB_RATING, qbRating, qbDropPoints } from '../src/lib/qbValue.js'
import { isDivisional, pairKey, meetings, pairSignal, teamDivisionForm, divisionalAdjustment, shrink } from '../src/lib/divisional.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/generated/game-model.json')
const DIVISION_MODEL = resolve(__dirname, '../src/data/generated/division-model.json')
const FIT_FROM = 2010
const QB_FROM = 2009
const WIND_THRESHOLD = 10
const WINDY = 15

const round = (n, d = 3) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d)

async function loadQbWeeks(fromSeason, toSeason) {
  const byName = new Map()
  const seasons = []
  for (let s = fromSeason; s <= toSeason; s++) seasons.push(s)
  const results = []
  for (let i = 0; i < seasons.length; i += 4) {
    results.push(...await Promise.all(seasons.slice(i, i + 4).map(async (s) => [s, await fetchCSV(playerWeekUrl(s), { optional: true })])))
  }
  for (const [season, rows] of results) {
    if (!rows) continue
    requireColumns(rows, ['player_display_name', 'position', 'week', 'team', 'attempts', 'sacks_suffered', 'carries', 'passing_epa', 'rushing_epa'], `stats_player_week_${season}`)
    for (const r of rows) {
      if (r.position !== 'QB') continue
      const plays = (num(r.attempts) ?? 0) + (num(r.sacks_suffered) ?? 0) + (num(r.carries) ?? 0)
      if (!plays) continue
      const name = r.player_display_name
      if (!byName.has(name)) byName.set(name, [])
      byName.get(name).push({ season, week: Number(r.week), team: team(r.team), plays, epa: (num(r.passing_epa) ?? 0) + (num(r.rushing_epa) ?? 0) })
    }
  }
  return byName
}

/** Three-variable least squares (intercept, indoor, wind over threshold), with standard errors. */
function fitWeather(records) {
  const indoor = (r) => (r.roof === 'dome' || r.roof === 'closed' ? 1 : 0)
  const windOver = (r) => (!indoor(r) && r.wind != null ? Math.max(0, r.wind - WIND_THRESHOLD) : 0)
  const rows = records.filter((r) => r.season >= 2008 && r.roof && (indoor(r) || r.wind != null))
  const X = rows.map((r) => [1, indoor(r), windOver(r)])
  const Y = rows.map((r) => r.homeScore + r.awayScore - r.baseTotal)
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]
  const b = [0, 0, 0]
  X.forEach((x, i) => { for (let p = 0; p < 3; p++) { b[p] += x[p] * Y[i]; for (let q = 0; q < 3; q++) A[p][q] += x[p] * x[q] } })
  const [[a1, b1, c1], [d1, e1, f1], [g1, h1, k1]] = A
  const det = a1 * (e1 * k1 - f1 * h1) - b1 * (d1 * k1 - f1 * g1) + c1 * (d1 * h1 - e1 * g1)
  const inv = [
    [(e1 * k1 - f1 * h1) / det, -(b1 * k1 - c1 * h1) / det, (b1 * f1 - c1 * e1) / det],
    [-(d1 * k1 - f1 * g1) / det, (a1 * k1 - c1 * g1) / det, -(a1 * f1 - c1 * d1) / det],
    [(d1 * h1 - e1 * g1) / det, -(a1 * h1 - b1 * g1) / det, (a1 * e1 - b1 * d1) / det]
  ]
  const beta = inv.map((row) => row.reduce((s, v, j) => s + v * b[j], 0))
  const sse = Y.reduce((s, y, i) => s + (y - X[i].reduce((t, v, j) => t + v * beta[j], 0)) ** 2, 0)
  const s2 = sse / (Y.length - 3)
  const se = [0, 1, 2].map((i) => Math.sqrt(s2 * inv[i][i]))
  return {
    n: Y.length,
    indoorCoefficient: round(beta[1], 2),
    indoorSe: round(se[1], 2),
    indoor: round(shrink(beta[1], se[1]), 2),
    windCoefficient: round(beta[2], 3),
    windSe: round(se[2], 3),
    windPerMph: round(shrink(beta[2], se[2]), 3),
    windThreshold: WIND_THRESHOLD,
    coldTested: 'Temperature below 40°F showed no reliable effect and is not used.'
  }
}

async function main() {
  const rows = await fetchCSV(GAMES_URL)
  requireColumns(rows, GAME_COLUMNS, 'games.csv')
  const all = rows.map(toGame).filter((g) => g.season >= 2002).map((g) => ({ ...g, divisional: isDivisional(g.home, g.away) }))
  const finished = all.filter((g) => g.homeScore != null && g.awayScore != null)
  const season = Math.max(...finished.map((g) => g.season))
  const throughDate = finished.reduce((m, g) => (g.date > m ? g.date : m), '')

  // ---- 1. replay ----
  const records = replayModel(finished)
  console.log(`Replayed ${records.length} games, 2002-${season}`)

  // ---- 2a. quarterback value ----
  const qbWeeks = await loadQbWeeks(QB_FROM, season)
  const ratingOf = (name, s, w) => qbRating(qbWeeks.get(name), s, w).rating
  const qx = []
  const qy = []
  for (const r of records) {
    if (r.season < FIT_FROM) continue
    const h = qbChanged(r, 'home') ? ratingOf(r.homePrimaryQb, r.season, r.week) - ratingOf(r.homeQb, r.season, r.week) : 0
    const a = qbChanged(r, 'away') ? ratingOf(r.awayPrimaryQb, r.season, r.week) - ratingOf(r.awayQb, r.season, r.week) : 0
    r.qbGap = { home: h, away: a }
    if (h || a) {
      qx.push((a - h) * QB_RATING.playsPerGame)
      qy.push(r.homeScore - r.awayScore - r.baseMargin)
    }
  }
  const qf = ols(qx, qy)
  const flatX = []
  const flatY = []
  for (const r of records) {
    if (r.season < FIT_FROM || !r.qbGap || (!r.qbGap.home && !r.qbGap.away)) continue
    flatX.push((qbChanged(r, 'away') ? 1 : 0) - (qbChanged(r, 'home') ? 1 : 0))
    flatY.push(r.homeScore - r.awayScore - r.baseMargin)
  }
  const ff = ols(flatX, flatY)
  const mse = (xs, ys, b) => xs.reduce((s, x, i) => s + (ys[i] - b * x) ** 2, 0) / xs.length
  const qbFit = {
    games: qx.length,
    coefficient: round(qf.b),
    se: round(qf.se),
    applied: round(shrink(qf.b, qf.se)),
    method: QB_RATING,
    comparedWithFlat: {
      flatPointsFitted: round(ff.b, 2),
      flatPointsSe: round(ff.se, 2),
      meanSquaredMiss: { none: round(mse(qx, qy, 0), 1), flat3: round(mse(flatX, flatY, 3), 1), qbValue: round(mse(qx, qy, qf.b), 1) }
    }
  }
  console.log('QB value:', JSON.stringify(qbFit))

  // ---- 2b. weather ----
  const weatherFit = fitWeather(records)
  console.log('Weather:', JSON.stringify(weatherFit))
  const windy = records.filter((r) => r.season >= 2008 && r.roof && r.roof !== 'dome' && r.roof !== 'closed' && r.wind != null && r.wind >= WINDY && r.total != null)
  const ouCount = (list) => ({ under: list.filter((r) => r.homeScore + r.awayScore < r.total).length, over: list.filter((r) => r.homeScore + r.awayScore > r.total).length, n: list.length })
  const mid = Math.round((2008 + season) / 2)
  const windAngle = {
    threshold: WINDY,
    since: 2008,
    ...ouCount(windy),
    early: { seasons: [2008, mid], ...ouCount(windy.filter((r) => r.season <= mid)) },
    late: { seasons: [mid + 1, season], ...ouCount(windy.filter((r) => r.season > mid)) },
    note: 'Game-time wind readings, not forecasts; closing totals already include the forecast.'
  }
  console.log('Wind angle:', JSON.stringify(windAngle))

  // ---- 3. grading: base vs. full model ----
  const divisionModel = existsSync(DIVISION_MODEL) ? JSON.parse(readFileSync(DIVISION_MODEL, 'utf8')) : null
  const divGames = finished.filter((g) => g.divisional)
  const venueShift = (r) => {
    const indoor = r.roof === 'dome' || r.roof === 'closed'
    let t = indoor ? weatherFit.indoor : 0
    if (!indoor && r.wind != null) t += weatherFit.windPerMph * Math.max(0, r.wind - WIND_THRESHOLD)
    return Math.max(-6, Math.min(3, t))
  }
  for (const r of records) {
    if (r.season < FIT_FROM) continue
    let divMargin = 0
    let divTotal = 0
    if (r.divisional && divisionModel?.fit) {
      const prior = meetings(divGames.filter((g) => g.date < r.date), r.home, r.away)
      const current = { [r.home]: { qb: r.homeQb }, [r.away]: { qb: r.awayQb } }
      const sig = pairSignal(prior, r.home, r.season, current)
      const fh = teamDivisionForm(divGames, r.home, r.season, r.date)
      const fa = teamDivisionForm(divGames, r.away, r.season, r.date)
      const adj = divisionalAdjustment({ home: r.home, away: r.away, neutral: r.neutral }, {
        fit: divisionModel.fit,
        pairs: { [pairKey(r.home, r.away)]: { team: r.home, atsResid: sig.atsResid, totalResid: sig.totalResid } },
        teamForm: { [r.home]: fh, [r.away]: fa }
      })
      divMargin = adj?.marginShift ?? 0
      divTotal = adj?.totalShift ?? 0
    }
    const qbPts = (gap) => qbDropPoints(gap, 0, qbFit.applied)
    const qbShift = r.qbGap ? qbPts(r.qbGap.away) - qbPts(r.qbGap.home) : 0
    r.full = { margin: r.baseMargin + divMargin + qbShift, total: r.baseTotal + divTotal + venueShift(r) }
  }
  const base = (r) => ({ margin: r.baseMargin, total: r.baseTotal })
  const full = (r) => r.full ?? base(r)
  const recent = season - 2
  const grading = {
    from: FIT_FROM,
    through: throughDate,
    base: gradeAgainstLines(records, base, { fromSeason: FIT_FROM }),
    full: gradeAgainstLines(records, full, { fromSeason: FIT_FROM }),
    fullRecent: gradeAgainstLines(records, full, { fromSeason: recent }),
    breakEven: 0.5238,
    note: 'A lean is the side the model favours against the closing line. At standard -110 prices a lean has to win 52.4% of decided bets to break even.'
  }
  for (const [k, g] of Object.entries({ base: grading.base, full: grading.full, recent: grading.fullRecent })) {
    console.log(`${k.padEnd(6)} ATS ${g.spread.winPct} (n ${g.spread.n}, MAE ${g.spread.modelMae} vs line ${g.spread.lineMae})  O/U ${g.total.winPct} (MAE ${g.total.modelMae} vs ${g.total.lineMae})  ML ROI ${g.moneyline.roi}`)
  }

  // ---- 4. current quarterback ratings ----
  const qbRatings = {}
  for (const [name, weeks] of qbWeeks) {
    const recentWeeks = weeks.filter((w) => w.season >= season - 1)
    if (!recentWeeks.length) continue
    const last = recentWeeks.reduce((m, w) => (w.season * 100 + w.week > m.season * 100 + m.week ? w : m))
    // Rated as of now: this season and the two before, every week played.
    const now = qbRating(weeks, season, 99)
    qbRatings[name] = {
      team: last.team,
      rating: round(now.rating, 4),
      plays: now.plays,
      seasonPlays: weeks.filter((w) => w.season === season).reduce((s, w) => s + w.plays, 0)
    }
  }

  // Each team's regular starter right now, by the same rule the replay
  // used: most starts in its last PRIMARY_QB_WINDOW games.
  const regularStarters = {}
  for (const t of new Set(finished.flatMap((g) => [g.home, g.away]))) {
    const starts = finished
      .filter((g) => (g.home === t || g.away === t) && g.season >= season - 1)
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .map((g) => (g.home === t ? g.homeQb : g.awayQb))
      .filter(Boolean)
      .slice(-PRIMARY_QB_WINDOW)
    const name = primaryQb(starts)
    if (name) regularStarters[t] = { name, lastStarts: starts }
  }

  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'nflverse/nfldata games.csv and nflverse weekly player stats',
    season,
    throughDate,
    fit: { qb: qbFit, weather: weatherFit },
    windAngle,
    grading,
    regularStarters,
    qbRatings
  }
  mkdirSync(dirname(OUT), { recursive: true })
  if (existsSync(OUT)) {
    try {
      const old = JSON.parse(readFileSync(OUT, 'utf8'))
      if (JSON.stringify({ ...old, generatedAt: null }) === JSON.stringify({ ...payload, generatedAt: null })) {
        console.log('game-model.json: unchanged')
        return
      }
    } catch { /* rewrite */ }
  }
  writeFileSync(OUT, JSON.stringify(payload) + '\n')
  console.log(`Wrote ${OUT} (${Object.keys(qbRatings).length} quarterbacks rated)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
