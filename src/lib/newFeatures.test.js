import { describe, it, expect } from 'vitest'
import { scoringContext } from './scoringContext.js'
import { postedMarket, findHistory } from '../data/postedMarkets.js'
import { windAlert, windAlertText, WINDY_MPH } from './windAlert.js'
import { findForecast } from '../data/forecasts.js'
import { inSeason, staleSources, dataSources } from './freshness.js'
import { easternToUtc } from '../../scripts/lib/nflverse.mjs'

describe('player projections scale to the posted line', () => {
  const projection = { margin: 3, total: 44, homeTeamTotal: 23.5, awayTeamTotal: 20.5, homeWinProb: 0.6 }
  it('uses the line\'s implied team totals when a real line is posted', () => {
    const c = scoringContext({}, projection, { simulated: false, consensus: { spreadHome: -9.5, total: 47.5 } })
    expect(c.contextSource).toBe('line')
    expect(c.homeTeamTotal).toBe(28.5)
    expect(c.awayTeamTotal).toBe(19)
    expect(c.margin).toBe(9.5)
    expect(c.model.homeTeamTotal).toBe(23.5)
  })
  it('keeps the model\'s numbers without a real line', () => {
    expect(scoringContext({}, projection, { simulated: true, consensus: { spreadHome: -9.5, total: 47.5 } }).homeTeamTotal).toBe(23.5)
    expect(scoringContext({}, projection, null).contextSource).toBe('model')
    expect(scoringContext({}, projection, { simulated: false, consensus: { spreadHome: -3, total: null } }).contextSource).toBe('model')
    expect(scoringContext({}, null, null)).toBeNull()
  })
})

describe('real line movement from daily snapshots', () => {
  const history = { games: { k: { home: 'ATL', away: 'DET', date: '2026-12-06', snapshots: [
    { at: '2026-11-29T13:40:00Z', spread: -3.5, total: 49.5 },
    { at: '2026-12-01T13:40:00Z', spread: -5.5, total: 51.5 },
    { at: '2026-12-05T13:40:00Z', spread: -6.5, total: 53.5 }
  ] } } }
  const game = { id: 'g', home: 'ATL', away: 'DET', kickoff: '2026-12-06T18:00:00Z' }
  it('finds a game\'s snapshots and turns them into home-spread movement', () => {
    const snaps = findHistory(game, history)
    expect(snaps).toHaveLength(3)
    const m = postedMarket(game, { spread: -6.5, total: 53.5 }, null, snaps)
    expect(m.open.spreadHome).toBe(3.5) // ATL getting 3.5 at open
    expect(m.consensus.spreadHome).toBe(6.5)
    expect(m.movement.map((x) => x.spreadHome)).toEqual([3.5, 5.5, 6.5])
    expect(m.open.total).toBe(49.5)
    expect(m.firstSeen).toBe('2026-11-29T13:40:00Z')
  })
  it('has no movement, and opens at the current line, without history', () => {
    const m = postedMarket(game, { spread: -6.5, total: 53.5 }, null, [])
    expect(m.movement).toEqual([])
    expect(m.open.spreadHome).toBe(6.5)
    expect(findHistory({ home: 'X', away: 'Y' }, history)).toEqual([])
  })
})

describe('the wind alert', () => {
  const model = { windAngle: { under: 235, over: 176, n: 417, since: 2008 } }
  const alerts = { summary: { graded: 3, vsClosing: { under: 2, over: 1, push: 0 } } }
  it('fires at 15+ mph at an open-air stadium only', () => {
    expect(windAlert({ home: 'BUF' }, 18, model, alerts)).toMatchObject({ windMph: 18, historical: { under: 235 }, forward: { under: 2, over: 1 } })
    expect(windAlert({ home: 'BUF' }, WINDY_MPH - 1, model, alerts)).toBeNull()
    expect(windAlert({ home: 'MIN' }, 25, model, alerts)).toBeNull() // dome
    expect(windAlert({ home: 'ARI' }, 25, model, alerts)).toBeNull() // retractable
    expect(windAlert({ home: 'BUF', neutral: true }, 25, model, alerts)).toBeNull()
    expect(windAlert({ home: 'BUF', status: 'final' }, 25, model, alerts)).toBeNull()
    expect(windAlert({ home: 'BUF' }, null, model, alerts)).toBeNull()
  })
  it('says both the historical record and this season\'s forecast record', () => {
    const t = windAlertText(windAlert({ home: 'BUF' }, 18, model, alerts))
    expect(t).toMatch(/57% of the time since 2008/)
    expect(t).toMatch(/2–1 for the under/)
  })
  it('reads the daily forecast file as a fallback', () => {
    const file = { generatedAt: 'x', games: [{ home: 'BUF', away: 'MIA', kickoff: '2026-12-06T18:00:00Z', windMph: 21, tempF: 30 }] }
    expect(findForecast({ home: 'BUF', away: 'MIA', kickoff: '2026-12-06T18:00:00Z' }, file)).toMatchObject({ windMph: 21, source: 'open-meteo-daily' })
    expect(findForecast({ home: 'BUF', away: 'NE', kickoff: '2026-12-06T18:00:00Z' }, file)).toBeNull()
  })
})

describe('kickoff times', () => {
  it('converts nflverse\'s Eastern times to UTC across daylight saving', () => {
    expect(easternToUtc('2026-12-06', '13:00')).toBe('2026-12-06T18:00:00.000Z') // EST
    expect(easternToUtc('2026-09-13', '13:00')).toBe('2026-09-13T17:00:00.000Z') // EDT
    expect(easternToUtc('2026-12-07', '20:15')).toBe('2026-12-08T01:15:00.000Z')
  })
})

describe('data freshness', () => {
  const now = Date.parse('2026-12-05T12:00:00Z')
  it('covers the new daily and weekly sources', () => {
    const labels = dataSources(now).map((r) => r.label)
    for (const l of ['Posted lines and line history', 'Kickoff forecasts', 'Wind alert record', 'Divisional history', 'Game model, QB ratings, track record']) {
      expect(labels).toContain(l)
    }
  })
  it('only warns during the season', () => {
    const soon = [{ kickoff: '2026-12-06T18:00:00Z' }]
    expect(inSeason(soon, now)).toBe(true)
    expect(inSeason([{ kickoff: '2026-12-06T18:00:00Z', preseason: true }], now)).toBe(false)
    expect(inSeason([], now)).toBe(false)
    expect(staleSources([], Date.parse('2027-06-01T00:00:00Z'))).toEqual([])
    // Six months on, in season, everything daily is stale.
    const later = Date.parse('2027-06-01T00:00:00Z')
    expect(staleSources([{ kickoff: '2027-06-02T18:00:00Z' }], later).length).toBeGreaterThan(3)
  })
})
