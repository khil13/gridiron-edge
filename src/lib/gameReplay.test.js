import { describe, it, expect } from 'vitest'
import { replayModel, gradeAgainstLines, qbChanged, ols } from './gameReplay.js'
import { leanRecord, trackRecord, BREAK_EVEN } from './leanRecord.js'
import gameModel from '../data/generated/game-model.json'

const g = (date, home, away, hs, as, extra = {}) => ({ season: 2025, week: 1, date, home, away, homeScore: hs, awayScore: as, ...extra })

describe('replaying the model', () => {
  it('projects each game before folding its result in', () => {
    const a = replayModel([g('2025-09-07', 'KC', 'BAL', 40, 0), g('2025-09-14', 'KC', 'BAL', 20, 20)])
    expect(a[0].baseMargin).toBeCloseTo(replayModel([g('2025-09-07', 'KC', 'BAL', 0, 40)])[0].baseMargin)
    expect(a[1].baseMargin).toBeGreaterThan(a[0].baseMargin) // KC's blowout moved the second projection
  })
  it('regresses ratings between seasons', () => {
    const r = replayModel([g('2024-09-07', 'KC', 'BAL', 40, 0, { season: 2024 }), g('2025-09-07', 'KC', 'BAL', 20, 20)])
    const same = replayModel([g('2024-09-07', 'KC', 'BAL', 40, 0, { season: 2024 }), g('2024-09-14', 'KC', 'BAL', 20, 20, { season: 2024 })])
    expect(r[1].baseMargin).toBeLessThan(same[1].baseMargin)
  })
  it('knows each team\'s regular quarterback from its recent starts', () => {
    const games = [1, 2, 3].map((w) => g(`2025-09-0${w}`, 'SF', 'SEA', 20, 10, { homeQb: 'Purdy', awayQb: 'Darnold' }))
    games.push(g('2025-09-28', 'SF', 'SEA', 10, 20, { homeQb: 'Jones', awayQb: 'Darnold' }))
    const r = replayModel(games)
    expect(qbChanged(r[3], 'home')).toBe(true)
    expect(qbChanged(r[3], 'away')).toBe(false)
    expect(qbChanged(r[0], 'home')).toBe(false) // no history yet
  })
})

describe('grading against the line', () => {
  const recs = [
    { season: 2020, baseMargin: 5, baseTotal: 40, homeScore: 24, awayScore: 17, spread: 3, total: 44 }, // lean home, covers; lean under, wins
    { season: 2020, baseMargin: -2, baseTotal: 50, homeScore: 20, awayScore: 10, spread: 1, total: 44 }, // lean away, loses; lean over, loses
    { season: 2020, baseMargin: 0, baseTotal: 44, homeScore: 17, awayScore: 14, spread: 3, total: 31 } // push; over, lands
  ]
  it('scores each lean against the closing number', () => {
    const r = gradeAgainstLines(recs)
    expect(r.spread.record).toEqual({ w: 1, l: 1, p: 1 })
    expect(r.total.record).toEqual({ w: 1, l: 1, p: 1 })
    expect(r.spread.buckets.reduce((s, b) => s + b.n, 0)).toBe(3)
  })
  it('fits a slope with its uncertainty', () => {
    const x = Array.from({ length: 100 }, (_, i) => i)
    const f = ols(x, x.map((v) => 2 * v + (v % 2 ? 1 : -1)))
    expect(f.b).toBeCloseTo(2, 2)
    expect(f.se).toBeLessThan(0.01)
  })
})

describe('the bundled track record', () => {
  it('is built and covers thousands of games', () => {
    const t = trackRecord(gameModel)
    expect(t.spread.n).toBeGreaterThan(4000)
    expect(t.from).toBe(2010)
  })
  it('only says a size of lean beats the vig when it clears break-even by more than noise', () => {
    const model = { grading: { full: { spread: { buckets: [
      { n: 2000, w: 1100, l: 900, winPct: 0.55 }, { n: 300, w: 162, l: 138, winPct: 0.54 }, { n: 10, w: 5, l: 5, winPct: 0.5 }, { n: 10, w: 5, l: 5, winPct: 0.5 }
    ] } } } }
    expect(leanRecord('spread', 1, model).beatsVig).toBe(true) // 55% on 2,000
    expect(leanRecord('spread', 2, model).beatsVig).toBe(false) // 54% on 300 is within noise of 52.4%
    expect(BREAK_EVEN).toBeCloseTo(0.524, 3)
  })
})
