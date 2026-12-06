/**
 * forecasts.js — the daily kickoff forecasts (game-forecasts.json, from
 * scripts/fetch-forecasts.mjs) and the strong-wind alert record
 * (wind-alerts.json).
 *
 * The app asks Open-Meteo for a fresh forecast from each visitor's browser;
 * the daily file is the fallback when that request fails (Open-Meteo
 * rate-limits busy shared connections), so the wind adjustment and the
 * wind alert still have something real to go on.
 */

import FORECASTS from './generated/game-forecasts.json'
import WIND_ALERTS from './generated/wind-alerts.json'

const DAY = 86400e3

/** The daily forecast for one game, shaped like the weather provider's result, or null. */
export function findForecast(game, file = FORECASTS) {
  if (!game?.home || !game?.away) return null
  const f = (file?.games ?? []).find((g) => g.home === game.home && g.away === game.away &&
    (!game.kickoff || Math.abs(new Date(game.kickoff) - new Date(g.kickoff)) < 2 * DAY))
  if (!f || f.windMph == null) return null
  return {
    tempF: f.tempF ?? null,
    windMph: f.windMph,
    gustMph: f.gustMph ?? null,
    maxGustMph: f.maxGustMph ?? null,
    precipProbability: f.precipProbability ?? null,
    precipIn: f.precipIn ?? null,
    snowIn: f.snowIn ?? null,
    weatherCode: null,
    condition: f.condition ?? null,
    forecastFor: f.forecastFor ?? f.kickoff,
    source: 'open-meteo-daily',
    fetchedAt: file.generatedAt
  }
}

export { FORECASTS, WIND_ALERTS }
