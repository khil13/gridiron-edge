/**
 * predictionLedger.js — the model's picks, recorded before kickoff and
 * graded after, so its record cannot be rewritten after the fact.
 *
 * scripts/log-predictions.mjs runs in a scheduled GitHub Action: before
 * each game it reproduces the app's own projection (same code, same data)
 * and records the model's side of the moneyline, spread and total at the
 * posted line and price. A game's entry is refreshed on each run until
 * kickoff and then never touched again except to grade it; every version
 * is in the repository's git history with its timestamp.
 *
 * Grading uses the price and line recorded at the time: a win pays at that
 * price, a 1-unit stake. Closing-line value compares the recorded number
 * with the closing line nflverse records once the game is final.
 *
 * Probability and confidence are different things and are kept apart:
 * `modelProb` is the model's chance the pick wins; `confidence` is how
 * much to trust it (betConfidence.js).
 */

import { winProbFromMargin, coverProbability, overProbability, devig, expectedValue, impliedProb } from './odds.js'
import { betConfidence } from './betConfidence.js'

const round = (n, d = 3) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d)

/**
 * The model's three picks for one game.
 *
 * @param {object} opts
 * @param {object} opts.game        { home, away }
 * @param {object} opts.projection  { margin, total, homeWinProb } (adjusted)
 * @param {object} opts.line        { spread (home favoured by), total, homeML, awayML,
 *                                    homeSpreadOdds, awaySpreadOdds, overOdds, underOdds }
 * @param {string} opts.gameLevel   the game's confidence (confidence.js)
 * @param {Function} [opts.leanRecordFor] (market, edge) => record (leanRecord.js)
 * @param {object} [opts.settings]  { marginSigma, totalSigma }
 */
export function gamePredictions({ game, projection, line, gameLevel = 'medium', leanRecordFor = null, settings = {} }) {
  const out = []
  if (!projection || !line) return out
  const sigmaM = settings.marginSigma ?? 13.2
  const sigmaT = settings.totalSigma ?? 10.4
  const conf = (market, edge) => {
    const record = leanRecordFor ? leanRecordFor(market, edge) : null
    return {
      ...betConfidence(market, edge, gameLevel, record),
      recordWinPct: record ? round(record.winPct ?? record.w / Math.max(1, record.w + record.l)) : null,
      recordRoi: record?.roi ?? null,
      recordN: record?.n ?? null
    }
  }

  // Moneyline
  if (line.homeML != null && line.awayML != null) {
    const pHome = winProbFromMargin(projection.margin, sigmaM)
    const { probs } = devig([line.homeML, line.awayML])
    const home = pHome - probs[0] >= 0
    const modelProb = home ? pHome : 1 - pHome
    const price = home ? line.homeML : line.awayML
    const edge = modelProb - (home ? probs[0] : probs[1])
    out.push({
      market: 'moneyline',
      selection: home ? game.home : game.away,
      line: null,
      price,
      modelProb: round(modelProb),
      marketProb: round(home ? probs[0] : probs[1]),
      edge: round(edge),
      ev: round(expectedValue(modelProb, price)),
      ...conf('moneyline', edge)
    })
  }

  // Spread (points the home team is favoured by → the home side's posted spread is its negative)
  if (line.spread != null) {
    const spreadHome = line.spread === 0 ? 0 : -line.spread
    const edgePts = projection.margin - line.spread
    const home = edgePts >= 0
    const sideLine = home ? spreadHome : -spreadHome
    const cover = coverProbability(home ? projection.margin : -projection.margin, sideLine, sigmaM)
    const price = home ? line.homeSpreadOdds : line.awaySpreadOdds
    const prices = [line.homeSpreadOdds, line.awaySpreadOdds]
    const marketProb = prices.every((p) => p != null) ? devig(prices).probs[home ? 0 : 1] : null
    out.push({
      market: 'spread',
      selection: home ? game.home : game.away,
      line: sideLine,
      price: price ?? null,
      modelProb: round(cover.win / Math.max(1e-9, cover.win + cover.lose)),
      pushProb: round(cover.push),
      marketProb: round(marketProb),
      edge: round(Math.abs(edgePts), 2),
      ev: price != null ? round(expectedValue(cover.win, price, cover.push)) : null,
      ...conf('spread', edgePts)
    })
  }

  // Total
  if (line.total != null) {
    const edgePts = projection.total - line.total
    const over = edgePts >= 0
    const p = overProbability(projection.total, line.total, sigmaT)
    const win = over ? p.win : 1 - p.win - p.push
    const lose = over ? 1 - p.win - p.push : p.win
    const price = over ? line.overOdds : line.underOdds
    const prices = [line.overOdds, line.underOdds]
    const marketProb = prices.every((x) => x != null) ? devig(prices).probs[over ? 0 : 1] : null
    out.push({
      market: 'total',
      selection: over ? 'over' : 'under',
      line: line.total,
      price: price ?? null,
      modelProb: round(win / Math.max(1e-9, win + lose)),
      pushProb: round(p.push),
      marketProb: round(marketProb),
      edge: round(Math.abs(edgePts), 2),
      ev: price != null ? round(expectedValue(win, price, p.push)) : null,
      ...conf('total', edgePts)
    })
  }
  return out
}

/** "BUF -8.5", "NE ML", "Over 44.5". */
export const pickLabel = (p) =>
  p.market === 'moneyline' ? `${p.selection} ML`
    : p.market === 'spread' ? `${p.selection} ${p.line > 0 ? '+' : ''}${p.line}`
    : `${p.selection === 'over' ? 'Over' : 'Under'} ${p.line}`

/** Profit in units of a 1-unit stake at American odds. */
export const unitsWon = (american) => (american > 0 ? american / 100 : 100 / -american)

/**
 * Grade one pick against the final score, at its recorded line and price,
 * and its closing-line value against the closing line.
 *
 * @param {object} pick
 * @param {object} final { homeScore, awayScore, closing: { spread, total, homeML, awayML } }
 * @param {object} game  { home, away }
 */
export function gradePick(pick, final, game) {
  const margin = final.homeScore - final.awayScore
  const total = final.homeScore + final.awayScore
  const home = pick.selection === game.home
  let result
  if (pick.market === 'moneyline') {
    result = margin === 0 ? 'push' : (margin > 0) === home ? 'win' : 'loss'
  } else if (pick.market === 'spread') {
    const r = (home ? margin : -margin) + pick.line
    result = r > 0 ? 'win' : r < 0 ? 'loss' : 'push'
  } else {
    const r = pick.selection === 'over' ? total - pick.line : pick.line - total
    result = r > 0 ? 'win' : r < 0 ? 'loss' : 'push'
  }
  const units = pick.price == null ? null : result === 'win' ? round(unitsWon(pick.price), 3) : result === 'loss' ? -1 : 0

  // Closing-line value: positive when the recorded number beat the close.
  let clv = null
  const c = final.closing ?? {}
  if (pick.market === 'spread' && c.spread != null) {
    const closingSide = home ? (c.spread === 0 ? 0 : -c.spread) : c.spread
    clv = round(pick.line - closingSide, 2) // points: e.g. took +3.5, closed +2.5 → +1
  } else if (pick.market === 'total' && c.total != null) {
    clv = round(pick.selection === 'over' ? c.total - pick.line : pick.line - c.total, 2)
  } else if (pick.market === 'moneyline' && c.homeML != null && c.awayML != null && pick.price != null) {
    const closeProb = devig([c.homeML, c.awayML]).probs[home ? 0 : 1]
    clv = round(closeProb - impliedProb(pick.price), 4) // win chance: closing no-vig vs the price taken
  }
  return { result, units, clv }
}

const emptyTally = () => ({ n: 0, wins: 0, losses: 0, pushes: 0, units: 0, staked: 0, priceSum: 0, priced: 0, clvSum: 0, clvN: 0 })
const addTo = (t, p) => {
  t.n++
  if (p.result === 'win') t.wins++
  else if (p.result === 'loss') t.losses++
  else t.pushes++
  if (p.units != null) { t.units += p.units; t.staked += p.result === 'push' ? 0 : 1 }
  if (p.price != null) { t.priceSum += p.price > 0 ? p.price / 100 + 1 : 100 / -p.price + 1; t.priced++ }
  if (p.clv != null) { t.clvSum += p.clv; t.clvN++ }
}
const finish = (t) => ({
  n: t.n,
  wins: t.wins,
  losses: t.losses,
  pushes: t.pushes,
  winPct: t.wins + t.losses ? round(t.wins / (t.wins + t.losses), 3) : null,
  units: round(t.units, 2),
  roi: t.staked ? round(t.units / t.staked, 3) : null,
  avgDecimalOdds: t.priced ? round(t.priceSum / t.priced, 3) : null,
  avgClv: t.clvN ? round(t.clvSum / t.clvN, 3) : null
})

/**
 * The record: overall, by market, by confidence and by month, plus how
 * accurate the projections themselves were (straight-up winners, margin
 * and total misses, and a Brier score for the win probability).
 *
 * @param {object} ledger prediction-ledger.json
 * @param {object} [filter] { minConfidence: 'low'|'medium'|'high' } — leave out 'no edge' leans etc.
 */
export function summarizeLedger(ledger, { includeNoEdge = true } = {}) {
  const entries = Object.values(ledger?.entries ?? {})
  const graded = entries.filter((e) => e.final)
  const overall = emptyTally()
  const byMarket = {}
  const byConfidence = {}
  const byMonth = {}
  const clvByMarket = {}
  for (const e of graded) {
    for (const p of e.picks ?? []) {
      if (!p.result) continue
      if (!includeNoEdge && p.level === 'no edge') continue
      addTo(overall, p)
      addTo(byMarket[p.market] ??= emptyTally(), p)
      addTo(byConfidence[p.level] ??= emptyTally(), p)
      addTo(byMonth[e.kickoff.slice(0, 7)] ??= emptyTally(), p)
      if (p.clv != null) (clvByMarket[p.market] ??= []).push(p.clv)
    }
  }
  // Projection accuracy, whether or not a bet would have been placed.
  let winners = 0
  let decided = 0
  let marginErr = 0
  let totalErr = 0
  let brier = 0
  for (const e of graded) {
    const m = e.final.homeScore - e.final.awayScore
    const t = e.final.homeScore + e.final.awayScore
    if (m !== 0) {
      decided++
      if ((m > 0) === (e.projection.homeWinProb >= 0.5)) winners++
      brier += (e.projection.homeWinProb - (m > 0 ? 1 : 0)) ** 2
    }
    marginErr += Math.abs(e.projection.margin - m)
    totalErr += Math.abs(e.projection.total - t)
  }
  const pending = entries.filter((e) => !e.final)
  return {
    games: graded.length,
    pending: pending.length,
    firstLogged: entries.reduce((m, e) => (!m || e.firstLoggedAt < m ? e.firstLoggedAt : m), null),
    overall: finish(overall),
    byMarket: Object.fromEntries(Object.entries(byMarket).map(([k, v]) => [k, finish(v)])),
    byConfidence: Object.fromEntries(Object.entries(byConfidence).map(([k, v]) => [k, finish(v)])),
    byMonth: Object.fromEntries(Object.entries(byMonth).sort().map(([k, v]) => [k, finish(v)])),
    accuracy: graded.length ? {
      winnerPct: decided ? round(winners / decided, 3) : null,
      marginMae: round(marginErr / graded.length, 2),
      totalMae: round(totalErr / graded.length, 2),
      brier: decided ? round(brier / decided, 4) : null
    } : null
  }
}
