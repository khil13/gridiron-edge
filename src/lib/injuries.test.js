import { describe, it, expect } from 'vitest'
import { starterQbOut, applyInjuryAdjustment, QB_OUT_POINTS, injuryTable, reportCoversSlate, practiceShort } from './injuries.js'

describe('starterQbOut', () => {
  it('reads the build-time-verified starter directly', () => {
    const report = { starterQbOut: { CHI: { name: 'Caleb Williams', injury: 'Hamstring' } } }
    expect(starterQbOut('CHI', report)).toEqual({ name: 'Caleb Williams', injury: 'Hamstring' })
  })

  it('returns null for a team with no entry, or a missing/unchecked report', () => {
    expect(starterQbOut('CHI', { starterQbOut: {} })).toBeNull()
    expect(starterQbOut('CHI', { starterQbOut: null })).toBeNull()
    expect(starterQbOut('CHI', null)).toBeNull()
  })
})

describe('applyInjuryAdjustment', () => {
  const game = { home: 'CHI', away: 'GB' }
  const projection = { margin: 1, homeWinProb: 0.52, awayWinProb: 0.48, total: 44, modelSpreadHome: -1, modelSpreadAway: 1 }
  const settings = { marginSigma: 13.2 }

  it('passes a projection through unchanged (but annotated) when neither starter is out', () => {
    const report = { starterQbOut: {} }
    const result = applyInjuryAdjustment(game, projection, report, settings)
    expect(result.margin).toBe(1)
    expect(result.qbOut).toEqual({ home: null, away: null })
  })

  it('shifts the margin away from the home team when the home starter is out', () => {
    const report = { starterQbOut: { CHI: { name: 'Caleb Williams', injury: 'Hamstring' } } }
    const result = applyInjuryAdjustment(game, projection, report, settings)
    expect(result.margin).toBe(1 - QB_OUT_POINTS)
    expect(result.homeWinProb).toBeLessThan(projection.homeWinProb)
    expect(result.qbOut.home).toMatchObject({ name: 'Caleb Williams', injury: 'Hamstring', basis: 'flat', points: QB_OUT_POINTS })
    expect(result.qbOut.away).toBeNull()
  })

  it('shifts the margin toward the home team when the away starter is out', () => {
    const report = { starterQbOut: { GB: { name: 'Jordan Love', injury: 'Shoulder' } } }
    const result = applyInjuryAdjustment(game, projection, report, settings)
    expect(result.margin).toBe(1 + QB_OUT_POINTS)
    expect(result.homeWinProb).toBeGreaterThan(projection.homeWinProb)
  })

  it('keeps home and away probabilities complementary and totals consistent with the game total', () => {
    const report = { starterQbOut: { CHI: { name: 'Caleb Williams', injury: null } } }
    const result = applyInjuryAdjustment(game, projection, report, settings)
    expect(result.homeWinProb + result.awayWinProb).toBeCloseTo(1, 6)
    expect(result.homeTeamTotal + result.awayTeamTotal).toBeCloseTo(projection.total, 1)
  })

  it('returns a falsy projection unchanged', () => {
    expect(applyInjuryAdjustment(game, null, { starterQbOut: {} }, settings)).toBeNull()
  })
})

describe('injuryTable', () => {
  const official = [
    { name: 'Morgan Moses', position: 'T', status: null, injury: 'Foot', practiceStatus: 'Full Participation in Practice' },
    { name: 'Carlton Davis III', position: 'CB', status: 'Out', injury: 'Knee', practiceStatus: 'Did Not Participate In Practice' },
    { name: 'Christian Elliss', position: 'LB', status: 'Questionable', injury: 'Foot', practiceStatus: 'Limited Participation in Practice' }
  ]
  const espn = [
    { name: 'Carlton Davis', position: 'CB', designation: 'Out', rosterStatus: 'Active', since: '2026-12-04T20:00Z' },
    { name: 'Bryan Bresee', position: 'DT', designation: 'Injured Reserve', rosterStatus: 'Day-To-Day', since: '2026-08-19T12:07Z' },
    { name: 'Kyle Smith', position: 'WR', designation: 'Questionable', rosterStatus: 'Active', since: '2026-12-05T01:00Z' }
  ]

  it('merges ESPN designations onto official rows by name, suffixes ignored', () => {
    const { rows } = injuryTable(official, espn)
    const davis = rows.find((r) => r.name === 'Carlton Davis III')
    expect(davis.espn).toBe('Out')
    expect(davis.practice).toBe('DNP')
    expect(rows.find((r) => r.name === 'Morgan Moses').practice).toBe('Full')
  })

  it('sorts Out, then Doubtful, then Questionable, then the rest', () => {
    const { rows } = injuryTable(official, espn)
    expect(rows.map((r) => r.name)).toEqual(['Carlton Davis III', 'Christian Elliss', 'Morgan Moses'])
  })

  it('keeps ESPN-only designations apart when an official report is on file', () => {
    expect(injuryTable(official, espn).espnOnly.map((r) => r.name)).toEqual(['Kyle Smith'])
    expect(injuryTable(null, espn).espnOnly).toEqual([])
  })

  it('puts reserve-list players apart, since they are not a game-day question', () => {
    const { rows, reserve } = injuryTable(official, espn)
    expect(reserve.map((r) => r.name)).toEqual(['Bryan Bresee'])
    expect(rows.some((r) => r.name === 'Bryan Bresee')).toBe(false)
  })

  it('works with either source missing', () => {
    expect(injuryTable(null, espn).rows.map((r) => r.name)).toEqual(['Carlton Davis', 'Kyle Smith'])
    expect(injuryTable(official, null).rows).toHaveLength(3)
    expect(injuryTable(null, null)).toEqual({ rows: [], reserve: [], espnOnly: [] })
  })
})

describe('reportCoversSlate', () => {
  const report = { season: 2026, week: 13 }
  it('needs the same season and regular-season week', () => {
    expect(reportCoversSlate(report, { season: 2026, week: 13, seasonType: 2 })).toBe(true)
    expect(reportCoversSlate(report, { season: 2026, week: 14, seasonType: 2 })).toBe(false)
    expect(reportCoversSlate(report, { season: 2025, week: 13, seasonType: 2 })).toBe(false)
    expect(reportCoversSlate(report, { season: 2026, week: 1, seasonType: 3 })).toBe(false)
    expect(reportCoversSlate(null, { season: 2026, week: 13 })).toBe(false)
  })
})

describe('practiceShort', () => {
  it('abbreviates nflverse practice statuses', () => {
    expect(practiceShort('Did Not Participate In Practice')).toBe('DNP')
    expect(practiceShort('Limited Participation in Practice')).toBe('Limited')
    expect(practiceShort(null)).toBeNull()
  })
})
