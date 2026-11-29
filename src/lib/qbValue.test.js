import { describe, it, expect } from 'vitest'
import { QB_RATING, qbRating, qbDropPoints, qbOutPoints, MAX_QB_POINTS } from './qbValue.js'
import { quarterbackChanges, applyInjuryAdjustment, QB_OUT_POINTS, REGULAR_MIN_PLAYS } from './injuries.js'

describe('rating a quarterback', () => {
  it('starts every quarterback at replacement level and moves with evidence', () => {
    expect(qbRating([], 2026, 5).rating).toBeCloseTo(QB_RATING.prior)
    const good = Array.from({ length: 10 }, (_, i) => ({ season: 2026, week: i + 1, plays: 40, epa: 6 })) // +0.15 a play
    const r = qbRating(good, 2026, 11)
    expect(r.rating).toBeCloseTo((400 * 0.15 + QB_RATING.k * QB_RATING.prior) / (400 + QB_RATING.k), 6)
    expect(r.rating).toBeGreaterThan(0)
    expect(r.rating).toBeLessThan(0.15) // still shrunk toward the prior
    expect(r.plays).toBe(400)
  })
  it('never uses the week being rated or anything after it', () => {
    const weeks = [{ season: 2026, week: 5, plays: 40, epa: 40 }, { season: 2026, week: 6, plays: 40, epa: -40 }]
    expect(qbRating(weeks, 2026, 5).plays).toBe(0)
    expect(qbRating(weeks, 2026, 6).plays).toBe(40)
  })
  it('counts older seasons for less, and stops after three', () => {
    const lastYear = [{ season: 2025, week: 3, plays: 400, epa: 40 }]
    const thisYear = [{ season: 2026, week: 3, plays: 400, epa: 40 }]
    expect(qbRating(lastYear, 2026, 1).rating).toBeLessThan(qbRating(thisYear, 2026, 4).rating)
    expect(qbRating([{ season: 2022, week: 3, plays: 400, epa: 40 }], 2026, 1).plays).toBe(0)
  })
})

describe('points lost', () => {
  it('is the rating gap over a game of plays, scaled, never negative and capped', () => {
    expect(qbDropPoints(0.1, -0.1, 0.65)).toBeCloseTo(0.65 * 35 * 0.2)
    expect(qbDropPoints(-0.1, 0.1, 0.65)).toBe(0)
    expect(qbDropPoints(1, -1, 1)).toBe(MAX_QB_POINTS)
  })

  const model = {
    fit: { qb: { applied: 0.65 } },
    qbRatings: {
      Starter: { team: 'SF', rating: 0.12, seasonPlays: 400 },
      Backup: { team: 'SF', rating: -0.04, seasonPlays: 9 },
      Third: { team: 'SF', rating: -0.2, seasonPlays: 0 }
    }
  }
  it('uses the projected starter as the replacement when nflverse names one', () => {
    const r = qbOutPoints('SF', 'Starter', model, 'Third')
    expect(r.backup).toBe('Third')
    expect(r.points).toBeCloseTo(0.65 * 35 * 0.32, 1)
  })
  it('otherwise the team\'s most-used other quarterback', () => {
    const r = qbOutPoints('SF', 'Starter', model)
    expect(r.backup).toBe('Backup')
    expect(r.points).toBeCloseTo(0.65 * 35 * 0.16, 1)
  })
  it('falls back to the flat estimate when the starter has no rating', () => {
    expect(qbOutPoints('SF', 'Nobody', model)).toMatchObject({ points: 3, basis: 'flat' })
    expect(qbOutPoints('SF', 'Starter', null)).toMatchObject({ points: 3, basis: 'flat' })
  })
  it('rates an unknown replacement at replacement level', () => {
    const r = qbOutPoints('SF', 'Starter', model, 'Brand New Guy')
    expect(r.backupKnown).toBe(false)
    expect(r.backupRating).toBe(QB_RATING.prior)
  })
})

describe('spotting a quarterback change', () => {
  const model = {
    fit: { qb: { applied: 0.65 } },
    qbRatings: {
      'Brock Purdy': { team: 'SF', rating: 0.12, seasonPlays: 400 },
      'Mac Jones': { team: 'SF', rating: -0.04, seasonPlays: 9 },
      'Sam Darnold': { team: 'SEA', rating: 0.03, seasonPlays: 100 }
    }
  }
  const game = { home: 'SF', away: 'SEA' }
  it('takes the injury report first', () => {
    const report = { starterQbOut: { SF: { name: 'Brock Purdy', injury: 'Toe' } } }
    const c = quarterbackChanges(game, report, model, null)
    expect(c.home).toMatchObject({ name: 'Brock Purdy', reason: 'injury-report', backup: 'Mac Jones', basis: 'qb-value' })
  })
  it('also catches a projected starter who is not the regular, with no injury listed', () => {
    const c = quarterbackChanges(game, { starterQbOut: {} }, model, { home: 'Mac Jones', away: 'Sam Darnold' })
    expect(c.home).toMatchObject({ name: 'Brock Purdy', reason: 'projected-starter', backup: 'Mac Jones' })
    expect(c.away).toBeNull()
  })
  it('does not call it a change when the "regular" has barely played', () => {
    expect(model.qbRatings['Sam Darnold'].seasonPlays).toBeLessThan(REGULAR_MIN_PLAYS)
    const c = quarterbackChanges(game, { starterQbOut: {} }, model, { home: 'Brock Purdy', away: 'Someone Else' })
    expect(c.away).toBeNull()
  })
  it('moves the margin by the sized amount', () => {
    const projection = { margin: 3, homeWinProb: 0.6, awayWinProb: 0.4, total: 44, modelSpreadHome: -3, modelSpreadAway: 3 }
    const p = applyInjuryAdjustment(game, projection, { starterQbOut: {} }, { marginSigma: 13.2 }, { qbModel: model, projectedStarters: { home: 'Mac Jones' } })
    expect(p.margin).toBeCloseTo(3 - p.qbOut.home.points)
    expect(p.qbOut.home.points).not.toBe(QB_OUT_POINTS)
  })
})

describe('who counts as the regular starter', () => {
  it('is whoever started most of the last six games, ties to the more recent', async () => {
    const { primaryQb } = await import('./gameReplay.js')
    expect(primaryQb(['Winston', 'Winston', 'McCarthy', 'McCarthy', 'McCarthy', 'McCarthy'])).toBe('McCarthy')
    expect(primaryQb(['Willis', 'Willis', 'McCord', 'McCord'])).toBe('McCord')
    expect(primaryQb(['Only'])).toBeNull()
  })
  it('does not call a weeks-old change a new one', () => {
    const model = {
      fit: { qb: { applied: 0.65 } },
      regularStarters: { NYG: { name: 'J.J. McCarthy' } },
      qbRatings: { 'Jameis Winston': { team: 'NYG', rating: 0, seasonPlays: 300 }, 'J.J. McCarthy': { team: 'NYG', rating: -0.09, seasonPlays: 200 } }
    }
    const c = quarterbackChanges({ home: 'IND', away: 'NYG' }, { starterQbOut: {} }, model, { away: 'J.J. McCarthy' })
    expect(c.away).toBeNull()
  })
})
