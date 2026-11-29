/**
 * weatherAdjust.js — what the venue and the wind do to a game's total.
 *
 * Measured on every game since 2008 against what the app's model projected
 * (scripts/grade-games.mjs, nflverse games.csv's roof and game-time wind):
 * games under a dome or closed roof scored about two points more than the
 * model expected, and every mile an hour of wind above 10 took about 0.4
 * points off. Cold on its own showed no reliable effect, so it is left out.
 * The fitted numbers live in game-model.json and refit weekly.
 *
 * Live, the wind is Open-Meteo's forecast for kickoff at the home stadium,
 * which is less certain than the game-time readings the fit was made on.
 * A retractable roof may be open or shut on the day, so it gets half the
 * dome effect and half the wind effect.
 */

/** Never move a total further than this for weather, either way. */
export const MAX_WEATHER_SHIFT = { down: -6, up: 3 }

/**
 * @param {object} game   { neutral }
 * @param {object} venue  { roof: 'dome'|'retractable'|'outdoor'|null, windMph: number|null }
 * @param {object} fit    game-model.json fit.weather
 * @returns {{ totalShift, parts: Array<{ key, label, points }> } | null}
 */
export function weatherAdjustment(game, venue, fit) {
  if (!fit || game?.neutral || !venue?.roof) return null
  const parts = []
  const indoorShare = venue.roof === 'dome' ? 1 : venue.roof === 'retractable' ? 0.5 : 0
  if (indoorShare && fit.indoor) {
    parts.push({ key: 'roof', label: venue.roof === 'dome' ? 'Indoor game' : 'Retractable roof (may be shut)', points: fit.indoor * indoorShare })
  }
  const windShare = 1 - indoorShare
  if (windShare && venue.windMph != null && fit.windPerMph) {
    const over = Math.max(0, venue.windMph - fit.windThreshold)
    if (over > 0) parts.push({ key: 'wind', label: `Wind ${Math.round(venue.windMph)} mph forecast`, points: fit.windPerMph * over * windShare })
  }
  if (!parts.length) return null
  const sum = parts.reduce((s, p) => s + p.points, 0)
  const totalShift = Math.round(Math.min(MAX_WEATHER_SHIFT.up, Math.max(MAX_WEATHER_SHIFT.down, sum)) * 100) / 100
  return { totalShift, parts: parts.map((p) => ({ ...p, points: Math.round(p.points * 100) / 100 })) }
}

/** Fold the weather shift into a projection: the total and both team totals move, the margin does not. */
export function applyWeatherAdjustment(game, projection, venue, fit) {
  if (!projection) return projection
  const adj = weatherAdjustment(game, venue, fit)
  if (!adj) return projection
  const total = Math.round((projection.total + adj.totalShift) * 2) / 2
  return {
    ...projection,
    total,
    homeTeamTotal: Math.round(((total + projection.margin) / 2) * 2) / 2,
    awayTeamTotal: Math.round(((total - projection.margin) / 2) * 2) / 2,
    weather: adj
  }
}
