/**
 * scoringContext.js — the team points and margin player projections are
 * scaled to.
 *
 * When a real line is posted (nflverse's daily posted line, or a live odds
 * feed), its implied team totals are used: the closing line is the more
 * accurate number (it missed final margins by about 10.0 points since
 * 2010, the model by about 10.3; game-model.json), and the player
 * projections were graded with real lines as their game context
 * (propGrading.js), so the live app now matches what was measured.
 * Without a line, the model's own projection stands in, as before.
 *
 * The game projection itself (the Card's model column, the game page) is
 * untouched: this only feeds the player projections.
 */

import { winProbFromMargin } from './odds.js'

/**
 * @returns the projection's shape ({ homeTeamTotal, awayTeamTotal, margin,
 *   total, homeWinProb, ... }) plus `contextSource: 'line' | 'model'`, or
 *   null without a projection.
 */
export function scoringContext(game, projection = game?.projection, market = game?.market) {
  if (!projection) return null
  const c = market && !market.simulated ? market.consensus : null
  if (c?.spreadHome == null || c?.total == null) return { ...projection, contextSource: 'model' }
  const margin = -c.spreadHome
  const total = c.total
  const homeWinProb = winProbFromMargin(margin)
  return {
    ...projection,
    margin,
    total,
    homeTeamTotal: (total + margin) / 2,
    awayTeamTotal: (total - margin) / 2,
    homeWinProb,
    awayWinProb: 1 - homeWinProb,
    contextSource: 'line',
    model: { margin: projection.margin, total: projection.total, homeTeamTotal: projection.homeTeamTotal, awayTeamTotal: projection.awayTeamTotal }
  }
}
