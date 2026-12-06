import { describe, it, expect } from 'vitest'
import { gamePredictions, gradePick, summarizeLedger, unitsWon } from './predictionLedger.js'
import { betConfidence } from './betConfidence.js'
import ledgerFile from '../data/generated/prediction-ledger.json'

const game = { home: 'ATL', away: 'DET' }
const line = { spread: -6.5, total: 53.5, homeML: 260, awayML: -330, homeSpreadOdds: -107, awaySpreadOdds: -113, overOdds: -114, underOdds: -106 }

describe('recording picks', () => {
  const projection = { margin: -6, total: 50, homeWinProb: 0.32 }
  const picks = gamePredictions({ game, projection, line, gameLevel: 'high' })
  const by = (m) => picks.find((p) => p.market === m)
  it('takes the model\'s side of each market at the posted line and price', () => {
    expect(by('spread')).toMatchObject({ selection: 'ATL', line: 6.5, price: -107 }) // model DET by 6, line DET by 6.5
    expect(by('total')).toMatchObject({ selection: 'under', line: 53.5, price: -106 })
    expect(by('moneyline').selection).toBe('ATL') // 32% vs ~22% no-vig
  })
  it('keeps probability, value and confidence apart', () => {
    const s = by('spread')
    expect(s.modelProb).toBeGreaterThan(0.5)
    expect(s.edge).toBeCloseTo(0.5)
    expect(s.level).toBe('no edge') // half a point is under the 1.5-point bar
    expect(by('total').level).toBe('medium') // 3.5 points
  })
  it('records nothing for a market with no posted line', () => {
    expect(gamePredictions({ game, projection, line: { spread: -3 }, gameLevel: 'high' }).map((p) => p.market)).toEqual(['spread'])
  })
})

describe('confidence', () => {
  it('grows with the edge, is capped by the game, and by a record that has not beaten the vig', () => {
    expect(betConfidence('spread', 5, 'high').level).toBe('high')
    expect(betConfidence('spread', 5, 'low').level).toBe('low')
    expect(betConfidence('spread', 1, 'high').level).toBe('no edge')
    expect(betConfidence('spread', 5, 'high', { beatsVig: false })).toEqual({ level: 'low', cappedFrom: 'high' })
  })
})

describe('grading', () => {
  const final = { homeScore: 20, awayScore: 24, closing: { spread: -7, total: 52.5, homeML: 280, awayML: -350 } }
  it('grades at the recorded line and price', () => {
    expect(gradePick({ market: 'spread', selection: 'ATL', line: 6.5, price: -107 }, final, game)).toMatchObject({ result: 'win', units: 0.935 })
    expect(gradePick({ market: 'total', selection: 'under', line: 53.5, price: -106 }, final, game)).toMatchObject({ result: 'win' })
    expect(gradePick({ market: 'moneyline', selection: 'ATL', price: 260 }, final, game)).toMatchObject({ result: 'loss', units: -1 })
    expect(gradePick({ market: 'spread', selection: 'DET', line: -4, price: -110 }, final, game).result).toBe('push')
  })
  it('measures closing-line value from the bettor\'s side', () => {
    // Took ATL +6.5, closed ATL +7: half a point worse than the close.
    expect(gradePick({ market: 'spread', selection: 'ATL', line: 6.5, price: -107 }, final, game).clv).toBe(-0.5)
    // Took under 53.5, closed 52.5: a point better.
    expect(gradePick({ market: 'total', selection: 'under', line: 53.5, price: -106 }, final, game).clv).toBe(1)
    // Took ATL +260 (27.8% implied); the close had ATL around 21% no-vig: worse.
    expect(gradePick({ market: 'moneyline', selection: 'ATL', price: 260 }, final, game).clv).toBeLessThan(0)
  })
  it('pays a winning favourite and underdog correctly', () => {
    expect(unitsWon(-110)).toBeCloseTo(0.909, 3)
    expect(unitsWon(150)).toBe(1.5)
  })
})

describe('the record', () => {
  const ledger = {
    entries: {
      a: { kickoff: '2026-12-06T18:00:00Z', firstLoggedAt: '2026-12-05T13:40:00Z', projection: { margin: 3, total: 44, homeWinProb: 0.6 }, final: { homeScore: 24, awayScore: 17 },
        picks: [{ market: 'spread', level: 'low', price: -110, result: 'win', units: 0.909, clv: 0.5 }, { market: 'total', level: 'no edge', price: -110, result: 'loss', units: -1, clv: -1 }] },
      b: { kickoff: '2026-12-13T18:00:00Z', firstLoggedAt: '2026-12-12T13:40:00Z', projection: { margin: -2, total: 41, homeWinProb: 0.43 }, picks: [] }
    }
  }
  it('totals units, ROI and CLV by market, confidence and month', () => {
    const s = summarizeLedger(ledger)
    expect(s.overall).toMatchObject({ n: 2, wins: 1, losses: 1, units: -0.09 })
    expect(s.byMarket.spread.avgClv).toBe(0.5)
    expect(s.byConfidence['no edge'].n).toBe(1)
    expect(s.byMonth['2026-12'].n).toBe(2)
    expect(s.pending).toBe(1)
    expect(s.accuracy).toMatchObject({ winnerPct: 1, marginMae: 4, totalMae: 3 })
  })
  it('can leave out leans with no edge', () => {
    expect(summarizeLedger(ledger, { includeNoEdge: false }).overall.n).toBe(1)
  })
  it('the bundled record holds real pre-kickoff entries', () => {
    for (const e of Object.values(ledgerFile.entries)) {
      expect(new Date(e.loggedAt).getTime()).toBeLessThan(new Date(e.kickoff).getTime())
      expect(e.picks.length).toBeGreaterThan(0)
    }
  })
})
