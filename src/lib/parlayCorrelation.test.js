import { describe, it, expect } from 'vitest'
import { correlationWarnings, adjustedParlayProb, legInfo, CORRELATION } from './parlayCorrelation.js'

const leg = (o) => ({ gameId: 'g1', modelProb: 0.5, price: -110, ...o })

describe('parlay correlation file', () => {
  it('is measured on thousands of games', () => {
    expect(CORRELATION.games).toBeGreaterThan(5000)
    expect(CORRELATION.buckets).toHaveLength(3)
  })
})

describe('legInfo', () => {
  it('reads favorite or underdog from the line and price', () => {
    expect(legInfo(leg({ market: 'spread', side: 'home', line: -7 })).fav).toBe(true)
    expect(legInfo(leg({ market: 'moneyline', side: 'away', price: 240 })).fav).toBe(false)
  })
})

describe('correlationWarnings', () => {
  it('ignores legs from different games', () => {
    expect(correlationWarnings([leg({ label: 'A', market: 'spread', side: 'home', line: -3 }), leg({ gameId: 'g2', label: 'B', market: 'total', side: 'over', line: 44 })])).toEqual([])
  })

  it('flags both sides of one market', () => {
    const w = correlationWarnings([leg({ label: 'Over 44.5', market: 'total', side: 'over', line: 44.5 }), leg({ label: 'Under 44.5', market: 'total', side: 'under', line: 44.5 })])
    expect(w[0].kind).toBe('contradictory')
    expect(w[0].factor).toBe(0)
  })

  it('treats moneyline and spread on the same team as nearly one bet', () => {
    const legs = [leg({ label: 'BUF -8.5', market: 'spread', side: 'away', line: -8.5, modelProb: 0.52 }), leg({ label: 'BUF ML', market: 'moneyline', side: 'away', price: -450, modelProb: 0.78 })]
    const w = correlationWarnings(legs)
    expect(w[0].kind).toBe('redundant')
    expect(w[0].text).toMatch(/favorite that covers has always won/)
    // Counted once: the cover probability, not cover × win.
    expect(adjustedParlayProb(legs, w)).toBeCloseTo(0.52, 9)
  })

  it('uses the measured joint rate for a side and a total', () => {
    const legs = [leg({ label: 'BUF -8.5', market: 'spread', side: 'away', line: -8.5 }), leg({ label: 'Over 44.5', market: 'total', side: 'over', line: 44.5 })]
    const w = correlationWarnings(legs)
    expect(w[0].kind).toBe('measured')
    expect(w[0].factor).toBeGreaterThan(0.8)
    expect(w[0].factor).toBeLessThan(1.2)
    expect(w[0].text).toMatch(/if independent/)
    expect(adjustedParlayProb(legs, w)).toBeCloseTo(0.25 * w[0].factor, 9)
  })

  it('warns, without adjusting, on same-game props', () => {
    const w = correlationWarnings([leg({ label: 'Allen over 249.5 pass yds', market: 'prop' }), leg({ label: 'Over 44.5', market: 'total', side: 'over', line: 44.5 })])
    expect(w[0].kind).toBe('unmeasured')
    expect(w[0].factor).toBeNull()
  })
})

describe('moneyline with a total', () => {
  it('uses the straight-up record when the game spread is on the slip', () => {
    const legs = [
      leg({ label: 'BUF -8.5', market: 'spread', side: 'away', line: -8.5 }),
      leg({ label: 'BUF ML', market: 'moneyline', side: 'away', price: -450 }),
      leg({ label: 'Over 44.5', market: 'total', side: 'over', line: 44.5 })
    ]
    const w = correlationWarnings(legs).find((x) => x.legs.join() === 'BUF ML,Over 44.5')
    expect(w.kind).toBe('measured')
    expect(w.text).toMatch(/favorites on 7.5\+-point spreads won with the over/)
  })
})
