import { describe, it, expect } from 'vitest'
import { buildAlerts, watchSnapshot } from './alerts.js'

const now = Date.parse('2026-12-06T12:00:00Z')
const game = {
  id: '401', home: 'NE', away: 'BUF', kickoff: '2026-12-06T21:25:00Z', status: 'pre',
  market: { simulated: false, consensus: { spreadHome: 8.5, total: 44.5 } },
  projection: { qbOut: { home: { name: 'Drake Maye', backup: 'Tommy DeVito', reason: 'injury-report' }, away: null } }
}
const report = { season: 2026, week: 13, teams: { NE: [{ name: 'Drake Maye', position: 'QB', status: 'Out', injury: 'Fibula', practiceStatus: 'Did Not Participate In Practice' }, { name: 'Romeo Doubs', position: 'WR', status: 'Questionable' }] } }

describe('watchSnapshot', () => {
  it('keeps the line at the time of watching, never a simulated one', () => {
    expect(watchSnapshot(game, now)).toMatchObject({ spreadHome: 8.5, total: 44.5 })
    expect(watchSnapshot({ ...game, market: { simulated: true, consensus: { spreadHome: 3 } } }, now).spreadHome).toBeNull()
  })
})

describe('buildAlerts', () => {
  const watchlist = { games: { 401: { ...watchSnapshot(game, now), spreadHome: 12.5, total: 44.5 } }, teams: ['NE'], players: { p1: { name: 'Romeo Doubs', team: 'NE' } } }

  it('alerts on a line move, kickoff soon and a quarterback change for a watched game', () => {
    const a = buildAlerts({ watchlist, games: [game], report, now })
    const text = a.map((x) => x.text).join(' | ')
    expect(text).toMatch(/Spread moved from NE \+12.5 to \+8.5/)
    expect(text).toMatch(/Kicks off within 24 hours/)
    expect(text).toMatch(/Drake Maye is Out; Tommy DeVito expected/)
    expect(text).not.toMatch(/Total moved/)
  })

  it('reports a watched team\'s Out and Doubtful players and a watched player\'s status', () => {
    const a = buildAlerts({ watchlist, games: [game], report, now })
    expect(a.find((x) => x.id.startsWith('inj:NE')).text).toMatch(/Drake Maye \(QB, Out\)/)
    expect(a.find((x) => x.id.startsWith('pinj:p1')).text).toMatch(/Questionable on the week 13 report/)
  })

  it('does not repeat one quarterback change watched through both the game and the team', () => {
    const a = buildAlerts({ watchlist, games: [game], report, now })
    expect(a.filter((x) => x.id === 'qb:401:Drake Maye')).toHaveLength(1)
  })

  it('says nothing about injuries without this week\'s report', () => {
    const a = buildAlerts({ watchlist, games: [game], report: null, now })
    expect(a.some((x) => x.id.startsWith('inj:') || x.id.startsWith('pinj:'))).toBe(false)
  })

  it('gives a final score once the game is over', () => {
    const a = buildAlerts({ watchlist, games: [{ ...game, status: 'final', homeScore: 17, awayScore: 24 }], report, now })
    expect(a.find((x) => x.id === 'final:401').text).toBe('Final: BUF 24, NE 17.')
  })
})
