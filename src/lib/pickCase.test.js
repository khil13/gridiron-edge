import { describe, it, expect } from 'vitest'
import { pickCase } from './pickCase.js'

const game = { home: 'NE', away: 'BUF' }
const projection = {
  margin: -9.2, total: 46.5,
  qbOut: { home: { name: 'Drake Maye', backup: 'Tommy DeVito', points: 4.9, reason: 'injury-report' }, away: null },
  divisional: { marginShift: -0.3, totalShift: 0 },
  weather: { totalShift: -1.2, parts: [{ label: 'Wind 21 mph forecast', points: -1.2 }] }
}
const record = (beatsVig) => () => ({ n: 900, w: 480, l: 420, winPct: 0.533, beatsVig })
const injuries = {
  NE: [{ name: 'Drake Maye', position: 'QB', status: 'Out' }, { name: 'Romeo Doubs', position: 'WR', status: 'Questionable' }],
  BUF: [{ name: 'Christian Benford', position: 'CB', status: 'Questionable' }]
}

describe('pickCase', () => {
  const spread = { market: 'spread', selection: 'BUF', line: -8.5, modelProb: 0.52, pushProb: 0.03, edge: 0.7 }

  it('puts the opponent losing its quarterback and the divisional shift on the side of the pick', () => {
    const c = pickCase(spread, { game, projection, injuries, recordFor: record(false) })
    expect(c.evidence.join(' ')).toMatch(/Drake Maye is Out \(Tommy DeVito expected\)/)
    expect(c.evidence.join(' ')).toMatch(/Divisional history moves the margin 0.3 toward BUF/)
    expect(c.evidence.join(' ')).toMatch(/NE: 1 out or doubtful/)
  })

  it('always leads the risks with how often it loses anyway', () => {
    const c = pickCase(spread, { game, projection, recordFor: record(false) })
    expect(c.risks[0]).toMatch(/loses about 48% of the time \(plus 3% pushes\)/)
  })

  it('counts a record that does not beat the vig as a risk, and one that does as evidence', () => {
    expect(pickCase(spread, { game, projection, recordFor: record(false) }).risks.join(' ')).toMatch(/Not enough to beat the vig/)
    expect(pickCase(spread, { game, projection, recordFor: record(true) }).evidence.join(' ')).toMatch(/went 480-420/)
  })

  it('reads the EPA model in plain terms', () => {
    const agreement = { models: { epa: { margin: -6.3 } } }
    const c = pickCase(spread, { game, projection, agreement, recordFor: record(false) })
    expect(c.risks.join(' ')).toMatch(/EPA model disagrees: it has BUF winning by 6.3/)
  })

  it('treats wind as support for an under and a risk for an over', () => {
    const under = { market: 'total', selection: 'under', line: 47.5, modelProb: 0.55, edge: 1 }
    const over = { ...under, selection: 'over' }
    const forecast = { windMph: 21 }
    expect(pickCase(under, { game, projection, forecast, recordFor: record(false) }).evidence.join(' ')).toMatch(/Wind 21 mph forecast: takes 1.2 points off/)
    expect(pickCase(over, { game, projection, forecast, recordFor: record(false) }).risks.join(' ')).toMatch(/cuts against the over/)
  })

  it('describes line movement without calling it sharp money', () => {
    const lineMove = { openSpreadHome: 12.5, spreadHome: 8.5 }
    const text = pickCase(spread, { game, projection, lineMove, recordFor: record(false) }).risks.join(' ')
    expect(text).toMatch(/away from BUF/)
    expect(text).toMatch(/not confirmed sharp action/)
  })

  it('says when no injury report is on file', () => {
    expect(pickCase(spread, { game, projection, injuries: null, recordFor: record(false) }).risks.join(' ')).toMatch(/not on file yet/)
  })
})
