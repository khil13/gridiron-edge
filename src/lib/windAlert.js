/**
 * windAlert.js — flag open-air games forecast for strong wind.
 *
 * The one pattern in the replay that beat the closing line: since 2008,
 * games with 15+ mph of game-time wind went under the closing total about
 * 57% of the time, in both halves of the sample (game-model.json
 * windAngle). Game-time wind is not what a bettor has, though — a forecast
 * is. So the alert carries both the historical record and its own forward
 * record on forecasts this season (wind-alerts.json, graded as games
 * finish), and the forward record is the one to trust as it grows.
 *
 * Only fully open-air stadiums: a retractable roof may be shut, and a dome
 * has no wind.
 */

import { stadiumFor } from '../data/stadiums.js'
import { WIND_ALERTS } from '../data/forecasts.js'

export const WINDY_MPH = 15

/**
 * @param {object} game      dataset game ({ home, neutral, status })
 * @param {number|null} windMph  kickoff forecast
 * @param {object} model     game-model.json (for the historical record)
 */
export function windAlert(game, windMph, model, alerts = WIND_ALERTS) {
  if (!game || game.neutral || game.status === 'final' || windMph == null || windMph < WINDY_MPH) return null
  if (stadiumFor(game.home)?.roof !== 'outdoor') return null
  const h = model?.windAngle
  const s = alerts?.summary
  return {
    windMph: Math.round(windMph),
    historical: h ? { under: h.under, over: h.over, n: h.n, since: h.since } : null,
    forward: s ? { under: s.vsClosing?.under ?? 0, over: s.vsClosing?.over ?? 0, push: s.vsClosing?.push ?? 0, graded: s.graded ?? 0 } : null
  }
}

/** One sentence for the UI. */
export function windAlertText(alert) {
  if (!alert) return ''
  const parts = [`Wind ${alert.windMph} mph forecast at kickoff.`]
  if (alert.historical) {
    const { under, over, since } = alert.historical
    parts.push(`Games with 15+ mph of wind have gone under the closing total ${Math.round((under / (under + over)) * 100)}% of the time since ${since} (${under}–${over}), measured on game-time wind.`)
  }
  if (alert.forward) {
    parts.push(alert.forward.graded
      ? `On forecasts this season, alerts like this are ${alert.forward.under}–${alert.forward.over}${alert.forward.push ? `–${alert.forward.push}` : ''} for the under.`
      : 'This season’s forecast-based record starts with games like this one.')
  }
  return parts.join(' ')
}
