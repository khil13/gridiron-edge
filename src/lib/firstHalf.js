/**
 * firstHalf.js — first-half spread and total from a full-game projection
 * or line, using the shares and real outcome distributions fitted in
 * scripts/fetch-first-half.mjs (first-half.json).
 *
 * The expected first-half margin and total are fixed shares of the full
 * game's. Probabilities at a first-half line come from what first halves
 * have actually done at a similar full-game line — reweighted to the
 * expected value (tilt()) — so the tie rate (about 7%) and key numbers are
 * real rather than smoothed away. No team-specific "fast starter" adjustment is made: the
 * fit found none that persists (first-half.json teamTendency).
 */

import FIRST_HALF from '../data/generated/first-half.json' with { type: 'json' }
import { expectedValue } from './odds.js'

export { FIRST_HALF }

const bucketFor = (buckets, v) =>
  buckets.find((b) => v >= b.lo - 0.01 && v <= b.hi + 0.01) ?? (v < buckets[0].lo ? buckets[0] : buckets.at(-1))

/**
 * A bucket's real outcomes, reweighted to average `target` instead of the
 * bucket's own mean: each outcome's weight is multiplied by e^(θ·value),
 * with θ found by bisection. Unlike sliding every outcome over by a few
 * points, this keeps the real shape — the pile-up of tied halves and of
 * 3s and 7s stays where it is, only gently re-leaned toward one side.
 */
export function tilt(hist, target) {
  const vals = Object.entries(hist).map(([v, c]) => [Number(v), c])
  const n = vals.reduce((s, [, c]) => s + c, 0)
  const meanAt = (theta) => {
    let w = 0, m = 0
    for (const [v, c] of vals) { const e = c * Math.exp(theta * v); w += e; m += e * v }
    return m / w
  }
  let theta = 0
  if (target != null && Number.isFinite(target)) {
    const lo0 = Math.min(...vals.map(([v]) => v))
    const hi0 = Math.max(...vals.map(([v]) => v))
    const goal = Math.min(hi0 - 0.5, Math.max(lo0 + 0.5, target))
    let lo = -2, hi = 2
    for (let i = 0; i < 60; i++) {
      theta = (lo + hi) / 2
      if (meanAt(theta) < goal) lo = theta
      else hi = theta
    }
  }
  let w = 0
  for (const [v, c] of vals) w += c * Math.exp(theta * v)
  return vals.map(([v, c]) => [v, (c * Math.exp(theta * v)) / w || c / n])
}

const toDist = (pairs, map) => {
  const out = new Map()
  for (const [v, p] of pairs) {
    const k = map(v)
    out.set(k, (out.get(k) ?? 0) + p)
  }
  return out
}

/** Expected first-half home margin and total from full-game ones. */
export function firstHalfExpected({ margin, total }, file = FIRST_HALF) {
  if (!file?.fit) return null
  return {
    margin: margin == null ? null : file.fit.margin.k * margin,
    total: total == null ? null : file.fit.total.k * total,
    marginSd: file.fit.margin.sd,
    totalSd: file.fit.total.sd
  }
}

/**
 * Distribution of the first-half home margin (Map value → probability)
 * for a full-game expected home margin.
 */
export function firstHalfMarginDist(fullHomeMargin, file = FIRST_HALF) {
  if (fullHomeMargin == null || !file?.marginBuckets) return null
  const sign = fullHomeMargin >= 0 ? 1 : -1
  const b = bucketFor(file.marginBuckets, Math.abs(fullHomeMargin))
  return toDist(tilt(b.hist, file.fit.margin.k * Math.abs(fullHomeMargin)), (favMargin) => sign * favMargin)
}

/** Distribution of the first-half total for a full-game expected total. */
export function firstHalfTotalDist(fullTotal, file = FIRST_HALF) {
  if (fullTotal == null || !file?.totalBuckets) return null
  const b = bucketFor(file.totalBuckets, fullTotal)
  return toDist(tilt(b.hist, file.fit.total.k * fullTotal), (t) => t)
}

/** Home side at a first-half spread (the home team's line, e.g. -3.5). */
export function homeCoverProbs(dist, homeLine) {
  let win = 0, push = 0, lose = 0
  for (const [m, p] of dist ?? []) {
    const d = m + homeLine
    if (Math.abs(d) < 1e-9) push += p
    else if (d > 0) win += p
    else lose += p
  }
  return { win, push, lose }
}

/** Over at a first-half total line. */
export function overProbs(dist, line) {
  let win = 0, push = 0, lose = 0
  for (const [t, p] of dist ?? []) {
    if (Math.abs(t - line) < 1e-9) push += p
    else if (t > line) win += p
    else lose += p
  }
  return { win, push, lose }
}

/** Home win / tie / away win at halftime. */
export const halftimeResult = (dist) => {
  const r = homeCoverProbs(dist, 0)
  return { home: r.win, tie: r.push, away: r.lose }
}

/**
 * The fair first-half spread and total: the half-point line closest to
 * even, from the distribution (so a 7% tie rate is respected).
 */
export function fairLines(marginDist, totalDist) {
  const best = (fn) => {
    let pick = null
    for (let l = -20; l <= 60; l += 0.5) {
      const r = fn(l)
      if (!r) continue
      const gap = Math.abs(r.win - r.lose)
      if (!pick || gap < pick.gap) pick = { line: l, gap }
    }
    return pick?.line ?? null
  }
  return {
    homeSpread: marginDist ? best((l) => (l >= -20 && l <= 20 ? homeCoverProbs(marginDist, l) : null)) : null,
    total: totalDist ? best((l) => (l >= 0 ? overProbs(totalDist, l) : null)) : null
  }
}

/** One side's chance and expected value at a price, pushes refunded. */
export function sideValue(probs, price) {
  const decided = probs.win + probs.lose
  return {
    winProb: decided > 0 ? probs.win / decided : null,
    pushProb: probs.push,
    ev: price != null && Number.isFinite(price) ? expectedValue(probs.win, price, probs.push) : null
  }
}
