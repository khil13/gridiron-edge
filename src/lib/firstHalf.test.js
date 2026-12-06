import { describe, it, expect } from 'vitest'
import {
  FIRST_HALF, firstHalfExpected, firstHalfMarginDist, firstHalfTotalDist,
  homeCoverProbs, overProbs, halftimeResult, fairLines, sideValue
} from './firstHalf.js'

const sum = (d) => [...d.values()].reduce((s, p) => s + p, 0)

describe('first-half fit file', () => {
  it('is a real fit on thousands of games, with shares near a half', () => {
    expect(FIRST_HALF.games).toBeGreaterThan(3000)
    expect(FIRST_HALF.fit.total.k).toBeGreaterThan(0.45)
    expect(FIRST_HALF.fit.total.k).toBeLessThan(0.56)
    expect(FIRST_HALF.fit.margin.k).toBeGreaterThan(0.45)
    expect(FIRST_HALF.fit.margin.k).toBeLessThan(0.75)
  })
})

describe('firstHalfExpected', () => {
  it('scales the full-game margin and total by the fitted shares', () => {
    const e = firstHalfExpected({ margin: 7, total: 44 })
    expect(e.margin).toBeCloseTo(7 * FIRST_HALF.fit.margin.k, 6)
    expect(e.total).toBeCloseTo(44 * FIRST_HALF.fit.total.k, 6)
  })
})

describe('distributions', () => {
  it('sum to one and are centred near the expected value', () => {
    const m = firstHalfMarginDist(6.5)
    const t = firstHalfTotalDist(45.5)
    expect(sum(m)).toBeCloseTo(1, 9)
    expect(sum(t)).toBeCloseTo(1, 9)
    const mean = (d) => [...d].reduce((s, [v, p]) => s + v * p, 0)
    expect(Math.abs(mean(m) - 6.5 * FIRST_HALF.fit.margin.k)).toBeLessThan(0.8)
    expect(Math.abs(mean(t) - 45.5 * FIRST_HALF.fit.total.k)).toBeLessThan(0.8)
  })

  it('mirrors when the away team is favoured', () => {
    const home = halftimeResult(firstHalfMarginDist(3))
    const away = halftimeResult(firstHalfMarginDist(-3))
    expect(home.home).toBeCloseTo(away.away, 9)
    expect(home.tie).toBeCloseTo(away.tie, 9)
  })

  it('keeps the real halftime tie rate rather than a smooth curve', () => {
    expect(halftimeResult(firstHalfMarginDist(1)).tie).toBeGreaterThan(0.05)
  })
})

describe('line probabilities', () => {
  const d = new Map([[-3, 0.2], [0, 0.1], [3, 0.3], [7, 0.4]])
  it('grades the home side at its spread, with pushes', () => {
    expect(homeCoverProbs(d, -3)).toEqual({ win: 0.4, push: 0.3, lose: 0.30000000000000004 })
    expect(homeCoverProbs(d, 0.5).win).toBeCloseTo(0.8, 9)
  })
  it('grades the over', () => {
    const t = new Map([[20, 0.5], [21, 0.2], [24, 0.3]])
    expect(overProbs(t, 21)).toEqual({ win: 0.3, push: 0.2, lose: 0.5 })
  })
  it('finds the fair half-point line', () => {
    const { homeSpread, total } = fairLines(firstHalfMarginDist(7), firstHalfTotalDist(44))
    expect(homeSpread).toBeLessThan(0)
    expect(homeSpread).toBeGreaterThan(-8)
    expect(total).toBeGreaterThan(19)
    expect(total).toBeLessThan(26)
  })
  it('prices a side with pushes refunded', () => {
    const v = sideValue({ win: 0.5, push: 0.1, lose: 0.4 }, -110)
    expect(v.winProb).toBeCloseTo(0.5 / 0.9, 9)
    expect(v.ev).toBeCloseTo(0.5 * (100 / 110) - 0.4, 9)
  })
})

describe('tilt', () => {
  it('moves the average to the target while keeping the key-number pile-ups', async () => {
    const { tilt } = await import('./firstHalf.js')
    const hist = { '-7': 10, '-3': 15, 0: 20, 3: 25, 7: 20, 10: 10 }
    const d = tilt(hist, 3)
    const mean = d.reduce((s, [v, p]) => s + v * p, 0)
    expect(mean).toBeCloseTo(3, 3)
    expect(d.reduce((s, [, p]) => s + p, 0)).toBeCloseTo(1, 9)
    // Outcomes that never happened stay impossible; 0 keeps a real share.
    expect(d.some(([v]) => v === 1)).toBe(false)
    expect(d.find(([v]) => v === 0)[1]).toBeGreaterThan(0.12)
  })
})
