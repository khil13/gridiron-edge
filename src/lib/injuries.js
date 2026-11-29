/**
 * injuries.js — a real, bounded projection shift when a team's regular
 * starting quarterback will not start.
 *
 * Two real sources say so:
 *   - the NFL's official weekly injury report (via nflverse;
 *     scripts/fetch-injury-report.mjs), which flags a starter ruled Out
 *     after cross-checking him against real season passing volume;
 *   - nflverse's schedule data, which lists each upcoming game's projected
 *     starting quarterback — when that is not the team's regular starter
 *     (the quarterback with the most plays for it this season), he is
 *     benched, hurt or resting, whether or not the injury report says so.
 *
 * How much it costs is sized by the two quarterbacks involved (qbValue.js):
 * the gap between the regular starter's and the replacement's expected
 * points added per play, over a game's worth of plays, scaled by a factor
 * fitted on every quarterback change since 2010 (game-model.json). That
 * fit explained what the model missed in those games better than the flat
 * 3 points this used to apply, which remains the fallback for a
 * quarterback with no rating.
 */

import { winProbFromMargin } from './odds.js'
import { qbOutPoints } from './qbValue.js'

/** Fallback when a quarterback has no rating to size the change from. */
export const QB_OUT_POINTS = 3

/** @returns {{name: string, injury: string|null}|null} */
export function starterQbOut(team, injuryReport) {
  return injuryReport?.starterQbOut?.[team] ?? null
}

/**
 * A team's regular starter: whoever started most of its last six games
 * (game-model.json, the same rule the quarterback fit was built on), or —
 * for an older model file without that — its quarterback with the most
 * plays this season.
 */
export function regularQb(team, model) {
  const regular = model?.regularStarters?.[team]
  if (regular?.name) return { name: regular.name, ...(model.qbRatings?.[regular.name] ?? {}), seasonPlays: model.qbRatings?.[regular.name]?.seasonPlays ?? REGULAR_MIN_PLAYS, fromStarts: true }
  let best = null
  for (const [name, r] of Object.entries(model?.qbRatings ?? {})) {
    if (r.team === team && r.seasonPlays > 0 && (!best || r.seasonPlays > best.seasonPlays)) best = { name, ...r }
  }
  return best
}

/** Without recent starts on file, plays a "regular" needs this season before a different projected starter counts as a change. */
export const REGULAR_MIN_PLAYS = 150

/**
 * Whether each side's regular quarterback will not start, and what it costs.
 *
 * @returns {{ home: object|null, away: object|null }} each, when not null:
 *   { name, injury, reason: 'injury-report'|'projected-starter', points, basis, backup, ... }
 */
export function quarterbackChanges(game, injuryReport, qbModel = null, projectedStarters = null) {
  const out = {}
  for (const side of ['home', 'away']) {
    const team = game[side]
    const projected = projectedStarters?.[side] ?? null
    const reported = starterQbOut(team, injuryReport)
    let change = null
    if (reported) {
      change = { name: reported.name, injury: reported.injury ?? null, reason: 'injury-report' }
    } else if (projected && qbModel) {
      const regular = regularQb(team, qbModel)
      if (regular && regular.name !== projected && (regular.fromStarts || regular.seasonPlays >= REGULAR_MIN_PLAYS)) {
        change = { name: regular.name, injury: null, reason: 'projected-starter' }
      }
    }
    out[side] = change ? { ...change, ...qbOutPoints(team, change.name, qbModel, projected, QB_OUT_POINTS) } : null
  }
  return out
}

/**
 * Re-derive a projection's margin, win probabilities and team totals
 * around a quarterback change. Returns the same shape useDataset.js's
 * own preseason-shrink step already produces (base fields plus the ones
 * that move), so callers that already read `projection.margin` etc. don't
 * need to change. `qbOut.home` / `qbOut.away` carry who is out, why, who
 * replaces him and the points it cost.
 *
 * @param {object} game             { home, away }
 * @param {object|null} projection  projectGame()'s output (or already preseason-shrunk)
 * @param {object} injuryReport     generated/injury-report.json
 * @param {object} s                settings — only marginSigma is used
 * @param {object} [opts]           { qbModel: game-model.json, projectedStarters: { home, away } }
 */
export function applyInjuryAdjustment(game, projection, injuryReport, s, { qbModel = null, projectedStarters = null } = {}) {
  if (!projection) return projection

  const qbOut = quarterbackChanges(game, injuryReport, qbModel, projectedStarters)
  if (!qbOut.home && !qbOut.away) return { ...projection, qbOut }

  const shift = (qbOut.away?.points ?? 0) - (qbOut.home?.points ?? 0)
  const margin = projection.margin + shift
  const homeWinProb = winProbFromMargin(margin, s?.marginSigma ?? 13.2)
  const homeTeamTotal = Math.round(((projection.total + margin) / 2) * 2) / 2
  const awayTeamTotal = Math.round(((projection.total - margin) / 2) * 2) / 2

  return {
    ...projection,
    margin,
    modelSpreadHome: -margin,
    modelSpreadAway: margin,
    homeWinProb,
    awayWinProb: 1 - homeWinProb,
    homeTeamTotal,
    awayTeamTotal,
    qbOut
  }
}
