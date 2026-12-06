/**
 * leanRecord.js — how the model's game leans have actually done against
 * the closing line, by how far the model was from it.
 *
 * Read from game-model.json, which scripts/grade-games.mjs rebuilds weekly
 * by replaying every game since 2010 through the full model (base ratings
 * plus the divisional, quarterback and weather adjustments). This is the
 * honest yardstick for any "the model likes X" read: at standard -110
 * prices a lean has to win 52.4% of decided bets just to break even.
 */

import GAME_MODEL from '../data/generated/game-model.json' with { type: 'json' }
import { SPREAD_BUCKETS, TOTAL_BUCKETS, ML_BUCKETS } from './gameReplay.js'

export const BREAK_EVEN = 0.5238
const BUCKETS = { spread: SPREAD_BUCKETS, total: TOTAL_BUCKETS, moneyline: ML_BUCKETS }

/**
 * The record of past leans of about this size.
 *
 * @param {'spread'|'total'|'moneyline'} market
 * @param {number} edge  |model − line| in points (win chance for the moneyline)
 * @returns {{ n, w, l, winPct, roi, beatsVig, edge } | null}
 */
export function leanRecord(market, edge, model = GAME_MODEL) {
  const grading = model?.grading?.full?.[market]
  const ranges = BUCKETS[market]
  if (!grading?.buckets || !ranges || edge == null || !Number.isFinite(edge)) return null
  const i = ranges.findIndex(([lo, hi]) => Math.abs(edge) >= lo && Math.abs(edge) < hi)
  const b = grading.buckets[i]
  if (!b?.n) return null
  // Beating break-even by luck is easy on a few hundred bets, so a size of
  // lean only counts as beating the vig when its record stays above
  // break-even even one standard error lower.
  let beatsVig
  if (market === 'moneyline') {
    // Return per 1-unit bet has a standard error of at least 1/sqrt(n)
    // (more for underdogs, whose payouts swing further), so +0.1% on 974
    // bets is noise, not an edge.
    beatsVig = (b.roi ?? -1) - 1 / Math.sqrt(Math.max(1, b.n)) > 0
  } else {
    const decided = b.w + b.l
    const se = decided ? Math.sqrt(b.winPct * (1 - b.winPct) / decided) : 1
    beatsVig = b.winPct - se > BREAK_EVEN
  }
  return { ...b, beatsVig }
}

/** The headline record, for footnotes. */
export function trackRecord(model = GAME_MODEL) {
  const g = model?.grading
  if (!g?.full) return null
  return {
    from: g.from,
    through: g.through,
    spread: { winPct: g.full.spread.winPct, n: g.full.spread.n, modelMae: g.full.spread.modelMae, lineMae: g.full.spread.lineMae },
    total: { winPct: g.full.total.winPct, n: g.full.total.n, modelMae: g.full.total.modelMae, lineMae: g.full.total.lineMae },
    moneyline: { roi: g.full.moneyline.roi, n: g.full.moneyline.n },
    recent: g.fullRecent ? { spread: g.fullRecent.spread.winPct, total: g.fullRecent.total.winPct, n: g.fullRecent.spread.n, from: g.fullRecent.seasons?.[0] } : null,
    windAngle: model.windAngle ?? null
  }
}
