/**
 * gameReplay.js — replay the app's game model over past seasons, game by
 * game, and grade it against the closing line.
 *
 * Walk-forward and leak-free: every game is projected with the same
 * projectGame() the app uses, from ratings built only from games played
 * before it, then its real result is folded in. Season to season the
 * ratings carry over with the app's own offseason regression, and each
 * team's opening scoring rates are its real averages from the season
 * before — the same rules build-ratings.mjs and ratings.js apply live.
 *
 * The replay also records, for each game, the things later adjustments
 * need: whether a team started someone other than its regular quarterback,
 * and the wind and temperature at kickoff. That lets each adjustment be
 * fitted against what the base model missed, and the final model graded
 * on how its leans did against real closing spreads, totals and
 * moneylines (nflverse/nfldata games.csv).
 */

import { ELO_BASE, DEFAULT_SETTINGS, projectGame, updateElo, regressToMean } from './model.js'
import { impliedProb, winProbFromMargin } from './odds.js'

const LEAGUE_PPG = 22.1
/** A team's "regular" quarterback is whoever started most of its last this-many games. */
export const PRIMARY_QB_WINDOW = 6

const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d)

/**
 * @param {Array} games finished games, any order:
 *   { season, week, date, postseason, home, away, homeScore, awayScore,
 *     neutral, homeRest, awayRest, spread, total, homeML, awayML,
 *     homeSpreadOdds, awaySpreadOdds, overOdds, underOdds, homeQb, awayQb,
 *     roof, wind, temp, divisional }
 * @returns {Array} one record per game, in date order, with the base
 *   projection (baseMargin, baseTotal) and the pre-game context.
 */
export function replayModel(games, { settings = DEFAULT_SETTINGS } = {}) {
  const sorted = [...games]
    .filter((g) => Number.isFinite(g.homeScore) && Number.isFinite(g.awayScore))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))

  const teams = {}
  const team = (abbr) => (teams[abbr] ??= {
    elo: ELO_BASE, openingPpg: LEAGUE_PPG, openingPapg: LEAGUE_PPG, ppg: LEAGUE_PPG, papg: LEAGUE_PPG,
    pf: 0, pa: 0, g: 0, regPf: 0, regPa: 0, regG: 0, starts: []
  })
  let season = null
  const records = []

  for (const g of sorted) {
    if (g.season !== season) {
      // New season: regress ratings, open each team's scoring at last season's real averages.
      for (const t of Object.values(teams)) {
        t.elo = regressToMean(t.elo, settings.offseasonRegression)
        t.openingPpg = t.regG ? t.regPf / t.regG : LEAGUE_PPG
        t.openingPapg = t.regG ? t.regPa / t.regG : LEAGUE_PPG
        t.ppg = t.openingPpg
        t.papg = t.openingPapg
        t.pf = t.pa = t.g = 0
        t.regPf = t.regPa = t.regG = 0
      }
      season = g.season
    }
    const h = team(g.home)
    const a = team(g.away)

    const projection = projectGame(
      { home: g.home, away: g.away, neutral: g.neutral, homeRestDays: g.homeRest ?? 7, awayRestDays: g.awayRest ?? 7 },
      { [g.home]: { elo: h.elo, ppg: h.ppg, papg: h.papg }, [g.away]: { elo: a.elo, ppg: a.ppg, papg: a.papg } },
      settings
    )
    const primary = (t) => primaryQb(t.starts)

    records.push({
      season: g.season,
      week: g.week,
      date: g.date,
      postseason: !!g.postseason,
      home: g.home,
      away: g.away,
      neutral: !!g.neutral,
      divisional: !!g.divisional,
      baseMargin: projection.margin,
      baseTotal: projection.total,
      homeScore: g.homeScore,
      awayScore: g.awayScore,
      spread: g.spread,
      total: g.total,
      homeML: g.homeML,
      awayML: g.awayML,
      homeSpreadOdds: g.homeSpreadOdds,
      awaySpreadOdds: g.awaySpreadOdds,
      overOdds: g.overOdds,
      underOdds: g.underOdds,
      homeQb: g.homeQb,
      awayQb: g.awayQb,
      homePrimaryQb: primary(h),
      awayPrimaryQb: primary(a),
      roof: g.roof ?? null,
      wind: g.wind ?? null,
      temp: g.temp ?? null
    })

    const next = updateElo(h.elo, a.elo, g.homeScore, g.awayScore, settings)
    h.elo = next.home
    a.elo = next.away
    for (const [t, pf, pa, qb] of [[h, g.homeScore, g.awayScore, g.homeQb], [a, g.awayScore, g.homeScore, g.awayQb]]) {
      t.pf += pf
      t.pa += pa
      t.g += 1
      if (!g.postseason) { t.regPf += pf; t.regPa += pa; t.regG += 1 }
      const w = Math.min(1, t.g / 8)
      t.ppg = (t.pf / t.g) * w + t.openingPpg * (1 - w)
      t.papg = (t.pa / t.g) * w + t.openingPapg * (1 - w)
      if (qb) {
        t.starts.push(qb)
        if (t.starts.length > PRIMARY_QB_WINDOW) t.starts.shift()
      }
    }
  }
  return records
}

/**
 * A team's regular quarterback from its recent starters (oldest first):
 * whoever started the most of them, ties going to the more recent. The
 * same rule decides "regular" in the replay the quarterback fit is built
 * on and in the live app, so a change means the same thing in both.
 */
export function primaryQb(starts) {
  if (!starts || starts.length < 2) return null
  const counts = new Map()
  for (const q of starts) counts.set(q, (counts.get(q) ?? 0) + 1)
  let best = null
  for (let i = starts.length - 1; i >= 0; i--) {
    const q = starts[i]
    if (!best || counts.get(q) > counts.get(best)) best = q
  }
  return best
}

/** Whether a side started someone other than its regular quarterback. */
export const qbChanged = (r, side) => {
  const starter = r[`${side}Qb`]
  const regular = r[`${side}PrimaryQb`]
  return !!(starter && regular && starter !== regular)
}

export const SPREAD_BUCKETS = [[0, 1.5], [1.5, 2.5], [2.5, 4], [4, Infinity]]
export const TOTAL_BUCKETS = [[0, 2], [2, 3], [3, 5], [5, Infinity]]
export const ML_BUCKETS = [[0, 0.03], [0.03, 0.05], [0.05, 0.08], [0.08, Infinity]]
const bucketLabel = ([lo, hi], unit) => (hi === Infinity ? `${lo}+${unit}` : `${lo}–${hi}${unit}`)
const newTally = () => ({ n: 0, w: 0, l: 0, p: 0 })
const winPct = (t) => (t.w + t.l ? round(t.w / (t.w + t.l), 4) : null)
/** Profit in units on a 1-unit bet at American odds. */
const profit = (american, won) => (won ? (american > 0 ? american / 100 : 100 / -american) : -1)

/**
 * Grade a projection (base plus whatever `adjust` adds) against the
 * closing line, by how far the model was from the line.
 *
 * @param {Array} records  replayModel() output
 * @param {Function} adjust (record) => { margin, total } — the projection to grade
 * @param {object} opts    { fromSeason }
 */
export function gradeAgainstLines(records, adjust = (r) => ({ margin: r.baseMargin, total: r.baseTotal }), { fromSeason = 0 } = {}) {
  const spread = { all: newTally(), buckets: SPREAD_BUCKETS.map((b) => ({ edge: bucketLabel(b, ' pts'), ...newTally() })), absErr: 0, lineAbsErr: 0, n: 0 }
  const total = { all: newTally(), buckets: TOTAL_BUCKETS.map((b) => ({ edge: bucketLabel(b, ' pts'), ...newTally() })), absErr: 0, lineAbsErr: 0, n: 0 }
  const ml = { all: { ...newTally(), units: 0 }, buckets: ML_BUCKETS.map((b) => ({ edge: bucketLabel(b.map((x) => (x === Infinity ? x : Math.round(x * 100))), '%'), ...newTally(), units: 0 })), brier: 0, marketBrier: 0, n: 0 }
  const place = (list, buckets, edge) => list[buckets.findIndex(([lo, hi]) => edge >= lo && edge < hi)]
  const score = (t, res) => { t.n++; if (res > 0) t.w++; else if (res < 0) t.l++; else t.p++ }
  const seasons = new Set()

  for (const r of records) {
    if (r.season < fromSeason) continue
    const { margin, total: tot } = adjust(r)
    const actualMargin = r.homeScore - r.awayScore
    const actualTotal = r.homeScore + r.awayScore
    seasons.add(r.season)

    if (r.spread != null) {
      const edge = margin - r.spread
      const side = edge >= 0 ? 1 : -1
      const res = side * (actualMargin - r.spread)
      score(spread.all, res)
      score(place(spread.buckets, SPREAD_BUCKETS, Math.abs(edge)), res)
      spread.n++
      spread.absErr += Math.abs(margin - actualMargin)
      spread.lineAbsErr += Math.abs(r.spread - actualMargin)
    }
    if (r.total != null) {
      const edge = tot - r.total
      const side = edge >= 0 ? 1 : -1
      const res = side * (actualTotal - r.total)
      score(total.all, res)
      score(place(total.buckets, TOTAL_BUCKETS, Math.abs(edge)), res)
      total.n++
      total.absErr += Math.abs(tot - actualTotal)
      total.lineAbsErr += Math.abs(r.total - actualTotal)
    }
    if (r.homeML != null && r.awayML != null && actualMargin !== 0) {
      const ph = impliedProb(r.homeML)
      const pa = impliedProb(r.awayML)
      const pMarket = ph / (ph + pa)
      const p = winProbFromMargin(margin, DEFAULT_SETTINGS.marginSigma)
      const homeWon = actualMargin > 0 ? 1 : 0
      ml.n++
      ml.brier += (p - homeWon) ** 2
      ml.marketBrier += (pMarket - homeWon) ** 2
      const edge = p - pMarket
      const betHome = edge >= 0
      const won = betHome ? homeWon === 1 : homeWon === 0
      const price = betHome ? r.homeML : r.awayML
      const b = place(ml.buckets, ML_BUCKETS, Math.abs(edge))
      for (const t of [ml.all, b]) { t.n++; if (won) t.w++; else t.l++; t.units += profit(price, won) }
    }
  }

  const finish = (x) => ({
    n: x.n,
    record: { w: x.all.w, l: x.all.l, p: x.all.p },
    winPct: winPct(x.all),
    modelMae: x.n ? round(x.absErr / x.n, 2) : null,
    lineMae: x.n ? round(x.lineAbsErr / x.n, 2) : null,
    buckets: x.buckets.map((b) => ({ edge: b.edge, n: b.n, w: b.w, l: b.l, p: b.p, winPct: winPct(b) }))
  })
  const s = [...seasons].sort()
  return {
    seasons: s.length ? [s[0], s[s.length - 1]] : null,
    spread: finish(spread),
    total: finish(total),
    moneyline: {
      n: ml.n,
      brier: ml.n ? round(ml.brier / ml.n, 4) : null,
      marketBrier: ml.n ? round(ml.marketBrier / ml.n, 4) : null,
      record: { w: ml.all.w, l: ml.all.l },
      roi: ml.all.n ? round(ml.all.units / ml.all.n, 4) : null,
      buckets: ml.buckets.map((b) => ({ edge: b.edge, n: b.n, w: b.w, l: b.l, roi: b.n ? round(b.units / b.n, 4) : null }))
    }
  }
}

/** Ordinary least squares with an intercept: slope, its standard error, and n. */
export function ols(x, y) {
  const n = x.length
  if (n < 30) return { b: 0, se: null, n }
  let mx = 0; let my = 0
  for (let i = 0; i < n; i++) { mx += x[i]; my += y[i] }
  mx /= n; my /= n
  let sxx = 0; let sxy = 0
  for (let i = 0; i < n; i++) { sxx += (x[i] - mx) ** 2; sxy += (x[i] - mx) * (y[i] - my) }
  if (!sxx) return { b: 0, se: null, n }
  const b = sxy / sxx
  let sse = 0
  for (let i = 0; i < n; i++) sse += (y[i] - my - b * (x[i] - mx)) ** 2
  return { b, se: Math.sqrt(sse / (n - 2) / sxx), n }
}
