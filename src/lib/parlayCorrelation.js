/**
 * parlayCorrelation.js — warnings for parlay legs that are not independent,
 * with the real joint rate where it has been measured
 * (parlay-correlation.json, scripts/fit-parlay-correlation.mjs: every game
 * with a closing line since 1999).
 *
 * What the record shows, and so what this says:
 *   - a side against the spread and the total in the same game are close
 *     to independent at closing numbers (the market already prices the
 *     link), so those get the measured joint rate and a small adjustment;
 *   - the moneyline and the spread on the same team are nearly the same
 *     bet: a favourite that covers has won, and an underdog that wins has
 *     covered — the parlay price pays for two outcomes it does not get;
 *   - opposite sides of one market cannot both win (bar a middle);
 *   - props and team totals in the same game move with the score, and
 *     how much has not been measured here, so they get a plain warning
 *     and no adjustment.
 */

import CORRELATION from '../data/generated/parlay-correlation.json' with { type: 'json' }

export { CORRELATION }

const pct = (p) => `${(p * 100).toFixed(1)}%`
const range = (b) => (b.hi >= 99 ? `${b.lo}+` : `${b.lo}–${b.hi}`)

/** What a slip leg is, from its own fields (older legs may lack them). */
export function legInfo(leg) {
  const market = leg.market ?? null
  const info = { gameId: leg.gameId ?? null, market, side: leg.side ?? null, line: leg.line ?? null, label: leg.label }
  if (market === 'spread') info.fav = leg.line != null ? leg.line < 0 : null
  if (market === 'moneyline') info.fav = leg.price != null ? leg.price < 0 : null
  return info
}

const bucketFor = (line, file) => {
  const l = Math.abs(line ?? NaN)
  return (file?.buckets ?? []).find((b) => l >= b.lo && l <= b.hi) ?? null
}

const share = (counts, key) => {
  const n = Object.values(counts).reduce((s, v) => s + v, 0)
  return n ? counts[key] / n : null
}
const marginal = (counts, prefix, pos) => {
  const n = Object.values(counts).reduce((s, v) => s + v, 0)
  if (!n) return null
  return Object.entries(counts).filter(([k]) => k.split('|')[pos] === prefix).reduce((s, [, v]) => s + v, 0) / n
}

/**
 * Warnings for every pair of legs from the same game.
 *
 * @returns {Array<{ legs: [string, string], kind: 'contradictory'|'redundant'|'measured'|'unmeasured', text: string, factor: number|null }>}
 *   factor: what to multiply the independent joint probability by (null = no adjustment)
 */
export function correlationWarnings(legs, file = CORRELATION) {
  const out = []
  const infos = legs.map(legInfo)
  for (let i = 0; i < infos.length; i++) {
    for (let j = i + 1; j < infos.length; j++) {
      const a = infos[i]
      const b = infos[j]
      if (!a.gameId || a.gameId !== b.gameId) continue
      const pair = [a.label, b.label]
      const markets = [a.market, b.market]
      const has = (m) => markets.includes(m)
      const other = (m) => (a.market === m ? b : a)
      const one = (m) => (a.market === m ? a : b)

      // Same market, both sides.
      if (a.market && a.market === b.market && a.market !== 'prop' && a.market !== 'teamTotal' && a.side && b.side && a.side !== b.side) {
        const middle = a.market !== 'moneyline' && a.line != null && b.line != null && Math.abs(a.line) !== Math.abs(b.line)
        out.push({ legs: pair, kind: 'contradictory', factor: middle ? null : 0,
          text: middle ? 'Opposite sides of the same market — both win only if the result lands between the two lines.'
            : 'Opposite sides of the same market — they cannot both win.' })
        continue
      }

      // Moneyline + spread.
      if (has('moneyline') && has('spread')) {
        const ml = one('moneyline')
        const sp = other('moneyline')
        const sameTeam = ml.side && sp.side ? ml.side === sp.side : null
        const bucket = bucketFor(sp.line, file)
        if (sameTeam && bucket) {
          const x = bucket.suAts
          const favWins = x['favWin|favCover'] + x['favWin|dogCover']
          const coverGivenWin = favWins ? x['favWin|favCover'] / favWins : null
          out.push({ legs: pair, kind: 'redundant', factor: 'redundant',
            text: sp.fav
              ? `Nearly the same bet: a favorite that covers has always won. Since ${file.from}, favorites of ${range(bucket)} points who won covered ${pct(coverGivenWin)} of the time. The parlay price pays as if both had to happen separately; the model probability here counts it once.`
              : 'Nearly the same bet: an underdog that wins outright has always covered. The parlay price pays as if both had to happen separately; the model probability here counts it once.' })
        } else if (sameTeam === false) {
          out.push({ legs: pair, kind: 'contradictory', factor: null, text: 'One team to win and the other to cover — both win only when the favorite wins by less than the spread.' })
        }
        continue
      }

      // Side + total.
      if ((has('spread') || has('moneyline')) && has('total')) {
        const side = has('spread') ? one('spread') : one('moneyline')
        const tot = one('total')
        // A moneyline leg carries no spread; use the game's spread from
        // another leg on the slip when there is one.
        const spreadLine = side.market === 'spread' ? side.line : infos.find((x) => x.gameId === a.gameId && x.market === 'spread')?.line
        const bucket = spreadLine != null ? bucketFor(spreadLine, file) : null
        const counts = bucket ? (side.market === 'spread' ? bucket.ats : bucket.su) : null
        if (counts && side.fav != null && (tot.side === 'over' || tot.side === 'under')) {
          const sKey = side.fav ? 'fav' : 'dog'
          const joint = share(counts, `${sKey}|${tot.side}`)
          const indep = marginal(counts, sKey, 0) * marginal(counts, tot.side, 1)
          const factor = joint && indep ? joint / indep : null
          const outcome = side.market === 'spread' ? 'covered' : 'won'
          out.push({ legs: pair, kind: 'measured', factor,
            text: `Same game. Since ${file.from}, ${side.fav ? 'favorites' : 'underdogs'} on ${range(bucket)}-point spreads ${outcome} with the ${tot.side} ${pct(joint)} of the time vs ${pct(indep)} if independent — at closing numbers the market already prices most of this link.` })
        } else {
          out.push({ legs: pair, kind: 'unmeasured', factor: null, text: 'Same game: the side and the total are linked through the score; not measured for this combination.' })
        }
        continue
      }

      // Anything else in the same game (props, team totals, two props).
      out.push({ legs: pair, kind: 'unmeasured', factor: null,
        text: 'Same game: these move together with the score (a big day for one usually means points, and the other way round). How much has not been measured here, so the probability below assumes they are independent — it is not.' })
    }
  }
  return out
}

/**
 * The model's parlay probability with measured links applied: redundant
 * pairs counted once, contradictory pairs zeroed, measured side/total
 * pairs scaled by their real joint rate. An approximation (pairwise); the
 * plain product is shown beside it.
 */
export function adjustedParlayProb(legs, warnings) {
  let p = legs.reduce((s, l) => s * (l.modelProb ?? 0), 1)
  const byLabel = new Map(legs.map((l) => [l.label, l]))
  for (const w of warnings) {
    if (w.factor === 0) return 0
    if (w.factor === 'redundant') {
      const [x, y] = w.legs.map((k) => byLabel.get(k)?.modelProb ?? 1)
      p = p / Math.max(x, y)
    } else if (typeof w.factor === 'number') {
      p *= w.factor
    }
  }
  return Math.max(0, Math.min(1, p))
}
