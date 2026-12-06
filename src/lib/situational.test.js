import { describe, it, expect } from 'vitest'
import { situationalSplits, commonOpponents, seasonRecords } from './situational.js'

// spread = points the home team is favoured by
const g = (date, home, away, hs, as, extra = {}) => ({ season: 2026, postseason: false, date, home, away, homeScore: hs, awayScore: as, spread: null, total: null, neutral: false, homeRest: 7, awayRest: 7, ...extra })
const games = [
  g('2026-09-10', 'BUF', 'MIA', 30, 10, { spread: 7, total: 45 }), // BUF home fav, covers, under
  g('2026-09-17', 'NYJ', 'BUF', 20, 17, { spread: -3, total: 40, awayRest: 6 }), // BUF road fav on short rest, loses; NYJ div
  g('2026-09-24', 'KC', 'BUF', 24, 27, { spread: 2.5, total: 50, awayRest: 7 }), // second straight road game, BUF dog, wins
  g('2026-10-08', 'BUF', 'DAL', 21, 21, { homeRest: 14 }), // off a bye, tie
  g('2026-10-15', 'KC', 'MIA', 31, 3),
  g('2026-10-22', 'NYJ', 'KC', 10, 13)
]

describe('situational splits', () => {
  const s = situationalSplits(games, 'BUF', 2026, 2026)
  it('counts straight up, against the spread and over/under by situation', () => {
    expect(s.all).toMatchObject({ games: 4, su: { w: 2, l: 1, t: 1 }, withLine: 3 })
    expect(s.home.su).toEqual({ w: 1, l: 0, t: 1 })
    expect(s.favorite).toMatchObject({ games: 2, ats: { w: 1, l: 1, p: 0 } })
    expect(s.underdog.su.w).toBe(1)
    expect(s.division.games).toBe(2)
    expect(s.nonconf.games).toBe(1) // DAL
  })
  it('knows rest, byes and back-to-back road games', () => {
    expect(s.shortRest.games).toBe(1)
    expect(s.offBye.games).toBe(1)
    expect(s.b2bRoad.games).toBe(1) // @KC after @NYJ
  })
  it('judges winning and losing opponents by their record that season', () => {
    const wp = seasonRecords(games, 2026)
    expect(wp.KC).toBeCloseTo(2 / 3) // KC 2-1
    expect(s.vsWinning.games).toBe(1) // KC
    expect(s.vsLosing.games).toBe(1) // MIA 0-2
  })
})

describe('common opponents', () => {
  it('lines up both teams\' results against teams they have both played', () => {
    const c = commonOpponents(games, 'BUF', 'KC', 2026)
    expect(c.rows.map((r) => r.opp).sort()).toEqual(['MIA', 'NYJ'])
    const mia = c.rows.find((r) => r.opp === 'MIA')
    expect(mia.aMargin).toBe(20)
    expect(mia.bMargin).toBe(28)
    expect(c.rows.some((r) => r.opp === 'KC' || r.opp === 'BUF')).toBe(false)
  })
})
