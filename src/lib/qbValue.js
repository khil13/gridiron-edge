/**
 * qbValue.js — how many points a team loses when its regular quarterback
 * is out, sized by how good he is and how good the man replacing him is.
 *
 * Each quarterback is rated by the expected points he adds per play (his
 * passing plus rushing EPA over dropbacks, sacks and carries; nflverse
 * weekly player stats), recency-weighted over this season and the two
 * before it and shrunk toward a replacement-level prior so a backup with
 * forty snaps is not rated off forty snaps. The drop in points is the gap
 * between the two ratings over a game's worth of quarterback plays,
 * scaled by a factor fitted on every game since 2010 in which a team
 * started someone other than its regular quarterback (see
 * scripts/grade-games.mjs): the gap explained the projection's miss in
 * those games better than the flat 3 points it replaces.
 */

/** Rating method; the fitted scale lives in game-model.json. */
export const QB_RATING = {
  /** Plays of replacement-level evidence every rating starts with. */
  k: 300,
  /** Replacement level: expected points added per play by a typical backup. */
  prior: -0.15,
  /** Each earlier season counts this much as the one after it. */
  decay: 0.6,
  /** Seasons looked back, including this one. */
  seasons: 3,
  /** Quarterback plays (dropbacks plus carries) in a typical game. */
  playsPerGame: 35
}

/** Caps on the shift, in points: an injury never helps, and never costs more than this. */
export const MAX_QB_POINTS = 10

const order = (season, week) => season * 100 + week

/**
 * One quarterback's rating as of a week, from his weekly lines before it.
 *
 * @param {Array} weeks  [{ season, week, plays, epa }] for this QB
 * @returns {{ rating: number, plays: number }}
 */
export function qbRating(weeks, season, week, opts = QB_RATING) {
  let we = 0
  let wp = 0
  let plays = 0
  for (const g of weeks ?? []) {
    if (order(g.season, g.week) >= order(season, week)) continue
    const age = season - g.season
    if (age < 0 || age >= opts.seasons) continue
    const w = opts.decay ** age
    we += w * g.epa
    wp += w * g.plays
    plays += g.plays
  }
  return { rating: (we + opts.k * opts.prior) / (wp + opts.k), plays }
}

/** Points a team loses going from `regular` to `backup` (ratings in EPA per play). */
export const qbDropPoints = (regular, backup, scale, opts = QB_RATING) =>
  Math.min(MAX_QB_POINTS, Math.max(0, scale * opts.playsPerGame * (regular - backup)))

/**
 * The points one team loses with its regular quarterback out.
 *
 * The replacement is the quarterback nflverse lists as this game's
 * projected starter when that is someone else, otherwise the team's
 * most-used other quarterback this season, otherwise an unknown
 * replacement-level backup. Without ratings at all, falls back to `flat`.
 *
 * @param {string} team
 * @param {string} outName           the regular starter ruled out
 * @param {object|null} model        game-model.json ({ fit.qb, qbRatings })
 * @param {string|null} projected    nflverse's projected starter for this game
 * @param {number} flat              fallback points
 */
export function qbOutPoints(team, outName, model, projected = null, flat = 3) {
  const scale = model?.fit?.qb?.applied
  const ratings = model?.qbRatings ?? {}
  const regular = ratings[outName]
  if (!scale || !regular) {
    return { points: flat, basis: 'flat', regular: outName, backup: null }
  }
  let backupName = projected && projected !== outName ? projected : null
  if (!backupName) {
    backupName = Object.entries(ratings)
      .filter(([name, r]) => r.team === team && name !== outName)
      .sort((a, b) => b[1].seasonPlays - a[1].seasonPlays)[0]?.[0] ?? null
  }
  const backup = backupName ? ratings[backupName] : null
  const backupRating = backup?.rating ?? QB_RATING.prior
  return {
    points: Math.round(qbDropPoints(regular.rating, backupRating, scale) * 10) / 10,
    basis: 'qb-value',
    regular: outName,
    regularRating: regular.rating,
    backup: backupName,
    backupRating,
    backupKnown: !!backup
  }
}
