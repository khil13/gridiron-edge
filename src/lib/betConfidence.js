/**
 * betConfidence.js — the one set of rules for how confident the app is in
 * a bet, shared by the Divisional History assessments and the prediction
 * record, so the two can never disagree.
 *
 * Confidence is NOT probability. A pick's probability is the model's
 * chance it wins; its confidence says how much to trust that number:
 * it grows with the model's edge over the line, is capped by the game's
 * overall confidence (confidence.js: model agreement, sample size, QB
 * status), and is capped at low whenever leans of that size have not
 * beaten the vig against closing lines since 2010 (leanRecord.js).
 */

export const LEVELS = ['low', 'medium', 'high']

/** Edge needed for low / medium / high: points for spreads and totals, win chance for moneylines. */
export const EDGE_THRESHOLDS = {
  moneyline: [0.03, 0.05, 0.08],
  spread: [1.5, 2.5, 4],
  total: [2, 3, 5]
}

export const minLevel = (a, b) => LEVELS[Math.min(LEVELS.indexOf(a), LEVELS.indexOf(b))]

/** 'low' | 'medium' | 'high', or null below the first threshold (no edge). */
export const edgeLevel = (edge, [low, med, high]) => (edge < low ? null : edge >= high ? 'high' : edge >= med ? 'medium' : 'low')

/**
 * The full rule: edge level, capped by the game, capped by the record.
 * @returns {{ level: 'no edge'|'low'|'medium'|'high', cappedFrom: string|null }}
 */
export function betConfidence(market, edge, gameLevel = 'medium', record = null) {
  const lvl = edgeLevel(Math.abs(edge), EDGE_THRESHOLDS[market])
  if (!lvl) return { level: 'no edge', cappedFrom: null }
  let level = minLevel(lvl, LEVELS.includes(gameLevel) ? gameLevel : 'medium')
  let cappedFrom = null
  if (record && !record.beatsVig && level !== 'low') {
    cappedFrom = level
    level = 'low'
  }
  return { level, cappedFrom }
}
