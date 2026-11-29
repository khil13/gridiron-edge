import { describe, it, expect } from 'vitest'
import { weatherAdjustment, applyWeatherAdjustment, MAX_WEATHER_SHIFT } from './weatherAdjust.js'

const fit = { indoor: 1.9, windPerMph: -0.37, windThreshold: 10 }
const game = { home: 'BUF', away: 'MIA' }

describe('weather and the total', () => {
  it('adds the indoor effect under a dome, whatever the wind', () => {
    expect(weatherAdjustment(game, { roof: 'dome', windMph: 30 }, fit).totalShift).toBeCloseTo(1.9)
  })
  it('takes points off for wind above the threshold outdoors', () => {
    expect(weatherAdjustment(game, { roof: 'outdoor', windMph: 20 }, fit).totalShift).toBeCloseTo(-3.7)
    expect(weatherAdjustment(game, { roof: 'outdoor', windMph: 8 }, fit)).toBeNull()
  })
  it('splits a retractable roof between the two', () => {
    const adj = weatherAdjustment(game, { roof: 'retractable', windMph: 20 }, fit)
    expect(adj.totalShift).toBeCloseTo(0.95 - 1.85)
    expect(adj.parts.map((p) => p.key)).toEqual(['roof', 'wind'])
  })
  it('does nothing without a forecast outdoors, at a neutral site or without a fit', () => {
    expect(weatherAdjustment(game, { roof: 'outdoor', windMph: null }, fit)).toBeNull()
    expect(weatherAdjustment({ ...game, neutral: true }, { roof: 'dome' }, fit)).toBeNull()
    expect(weatherAdjustment(game, { roof: 'dome' }, null)).toBeNull()
  })
  it('caps extreme wind', () => {
    expect(weatherAdjustment(game, { roof: 'outdoor', windMph: 60 }, fit).totalShift).toBe(MAX_WEATHER_SHIFT.down)
  })
  it('moves the total and team totals, not the margin', () => {
    const p = applyWeatherAdjustment(game, { margin: 3, total: 44, homeTeamTotal: 23.5, awayTeamTotal: 20.5 }, { roof: 'outdoor', windMph: 25 }, fit)
    expect(p.margin).toBe(3)
    expect(p.total).toBe(38.5)
    expect(p.homeTeamTotal - p.awayTeamTotal).toBeCloseTo(3, 0)
    expect(p.weather.parts[0].key).toBe('wind')
  })
})
