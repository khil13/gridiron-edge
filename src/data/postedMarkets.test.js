import { describe, it, expect } from 'vitest'
import { findPosted, postedMarket, postedMarkets } from './postedMarkets.js'

const file = {
  generatedAt: '2026-11-29T13:40:00Z',
  games: [
    { date: '2026-11-29', home: 'SF', away: 'SEA', spread: -1.5, total: 42.5, homeML: 103, awayML: -123, homeSpreadOdds: -110, awaySpreadOdds: -110, overOdds: -105, underOdds: -115, homeQb: 'Mac Jones', awayQb: 'Sam Darnold' },
    { date: '2026-12-06', home: 'NYG', away: 'SF', spread: null, total: null }
  ]
}

describe('posted lines', () => {
  it('matches a game by teams and kickoff date', () => {
    expect(findPosted({ home: 'SF', away: 'SEA', kickoff: '2026-11-30T01:25:00Z' }, file)).not.toBeNull()
    expect(findPosted({ home: 'SF', away: 'SEA', kickoff: '2026-12-20T01:25:00Z' }, file)).toBeNull()
    expect(findPosted({ home: 'SEA', away: 'SF', kickoff: '2026-11-30T01:25:00Z' }, file)).toBeNull()
  })
  it('turns nflverse\'s spread into the home spread books post', () => {
    const m = postedMarket({ id: 'g1' }, file.games[0], file.generatedAt)
    // nflverse -1.5: the home team is a 1.5-point underdog
    expect(m.consensus.spreadHome).toBe(1.5)
    expect(m.books[0].spread.away.line).toBe(-1.5)
    expect(m.books[0].moneyline).toEqual({ home: 103, away: -123 })
    expect(m.simulated).toBe(false)
    expect(m.source).toBe('nflverse')
    expect(m.projectedStarters.home).toBe('Mac Jones')
  })
  it('leaves a missing price null instead of inventing -110', () => {
    const m = postedMarket({ id: 'g1' }, { ...file.games[0], overOdds: null, homeSpreadOdds: null })
    expect(m.books[0].total.over).toBeNull()
    expect(m.books[0].spread.home.price).toBeNull()
  })
  it('gives a game with no posted line no market at all', () => {
    expect(postedMarket({ id: 'g2' }, file.games[1])).toBeNull()
    const r = postedMarkets([
      { id: 'a', home: 'SF', away: 'SEA', kickoff: '2026-11-30T01:25:00Z' },
      { id: 'b', home: 'NYG', away: 'SF', kickoff: '2026-12-06T18:00:00Z' }
    ], file)
    expect(r.matched).toBe(1)
    expect(Object.keys(r.markets)).toEqual(['a'])
  })
})
