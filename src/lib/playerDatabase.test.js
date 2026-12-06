import { describe, it, expect } from 'vitest'
import { passerRating, summarize, coverage, playerSplits, versusOpponent, positionGroup, COLUMNS } from './playerDatabase.js'

describe('passer rating', () => {
  it('matches the NFL formula at its known points', () => {
    expect(passerRating({ cmp: 20, att: 20, py: 300, ptd: 4, int: 0 })).toBeCloseTo(158.3, 1) // perfect
    expect(passerRating({ cmp: 0, att: 10, py: 0, ptd: 0, int: 3 })).toBe(0)
    // A real line: 25/35, 280 yds, 2 TD, 1 INT
    expect(passerRating({ cmp: 25, att: 35, py: 280, ptd: 2, int: 1 })).toBeCloseTo(102.08, 2) // (2.071 + 1.25 + 1.143 + 1.661) / 6 x 100
    expect(passerRating({ att: 0 })).toBeNull()
  })
})

const g = (s, w, o, h, stats) => ({ s, w, t: 'BUF', o, h, ...stats })
const player = {
  position: 'WR',
  games: [
    g(2025, 17, 'MIA', 1, { tgt: 10, rec: 7, rey: 90, ray: 120, ts: 0.3, snp: 0.9 }),
    g(2026, 1, 'MIA', 0, { tgt: 8, rec: 5, rey: 60, ray: 80, retd: 1, ts: 0.25, snp: 0.85 }),
    g(2026, 2, 'NYJ', 1, { tgt: 6, rec: 6, rey: 70, ray: 30, ts: 0.2, snp: 0.8 })
  ]
}

describe('summaries', () => {
  it('totals counting stats and computes rates from the totals', () => {
    const s = summarize(player.games.filter((x) => x.s === 2026))
    expect(s.totals).toMatchObject({ tgt: 14, rec: 11, rey: 130, retd: 1 })
    expect(s.rates.adot).toBeCloseTo(110 / 14)
    expect(s.rates.ypr).toBeCloseTo(130 / 11)
    expect(s.rates.targetShare).toBeCloseTo(0.225)
    expect(s.perGame.rey).toBe(65)
  })
  it('labels exactly which games a split covers', () => {
    expect(coverage(player.games)).toBe('2025 wk 17 – 2026 wk 2')
    expect(coverage(player.games.slice(1))).toBe('2026 wk 1–2')
  })
  it('keeps this season and last apart, and lets only the last-N rows cross', () => {
    const rows = playerSplits(player, 2026)
    const by = (l) => rows.find((r) => r.label === l)
    expect(by('2026 season').games).toBe(2)
    expect(by('2025 season').games).toBe(1)
    expect(by('Last 5').games).toBe(3)
    expect(by('Last 5').coverage).toBe('2025 wk 17 – 2026 wk 2')
    expect(by('Home, 2026').games).toBe(1)
    expect(by('Away, 2026').games).toBe(1)
  })
  it('finds every game against one opponent, both seasons', () => {
    const v = versusOpponent(player, 'MIA')
    expect(v.games).toBe(2)
    expect(v.totals.rey).toBe(150)
  })
  it('has columns for every position group', () => {
    for (const pos of ['QB', 'RB', 'FB', 'WR', 'TE', 'LB', 'CB']) expect(COLUMNS[positionGroup(pos)].length).toBeGreaterThan(5)
  })
})

describe('the bundled database', async () => {
  const index = (await import('../data/generated/players/index.json')).default
  it('indexes real players for this season and last', () => {
    expect(index.players.length).toBeGreaterThan(1500)
    expect(index.season - index.priorSeason).toBe(1)
  })
})

describe('prop research', async () => {
  const { researchRows, hitRate, startingLine, PROP_MARKETS, priceView, usageTrend } = await import('./propResearch.js')
  const { findPlayerId } = await import('./playerDatabase.js')
  const rr = PROP_MARKETS.RB.find((m) => m.key === 'rr')
  const td = PROP_MARKETS.RB.find((m) => m.key === 'td')
  const rb = { games: [
    { s: 2025, w: 18, t: 'NO', o: 'GB', h: 0, ry: 40, rey: 10, rtd: 1 },
    { s: 2026, w: 1, t: 'NO', o: 'GB', h: 1, ry: 80, rey: 20, car: 15, tgt: 3, snp: 0.7 },
    { s: 2026, w: 2, t: 'NO', o: 'ATL', h: 0, ry: 50, rey: 0, car: 12, tgt: 2, snp: 0.6 },
    { s: 2026, w: 3, t: 'NO', o: 'TB', h: 1, ry: 60, rey: 15, retd: 1, car: 14, tgt: 4, snp: 0.65 }
  ] }
  it('counts overs and unders of a combined market, pushes apart', () => {
    expect(hitRate(rb.games.filter((g) => g.s === 2026), rr, 75)).toMatchObject({ over: 1, under: 1, push: 1, overPct: 0.5, median: 75 })
  })
  it('labels every set of games, and keeps seasons apart except where the label says', () => {
    const rows = researchRows(rb, 2026, rr, 70.5, 'GB')
    const by = (l) => rows.find((r) => r.label === l)
    expect(by('2026 season')).toMatchObject({ games: 3, over: 2 })
    expect(by('Last 5').coverage).toBe('2025 wk 18 – 2026 wk 3')
    expect(by('vs GB, 2025–2026').games).toBe(2)
    expect(by('2025 season').games).toBe(1)
  })
  it('treats anytime touchdown as a yes/no market', () => {
    expect(startingLine(td, rb.games)).toBe(0.5)
    expect(hitRate(rb.games, td, 0.5).over).toBe(2)
  })
  it('starts the line near his season average', () => {
    expect(startingLine(rr, rb.games.filter((g) => g.s === 2026))).toBe(75.5)
  })
  it('turns entered prices into implied and no-vig chances, and ignores junk', () => {
    const p = priceView(-120, 100)
    expect(p.overImplied).toBeCloseTo(0.545, 3)
    expect(p.overNoVig + p.underNoVig).toBeCloseTo(1)
    expect(priceView('', -110)).toBeNull()
    expect(priceView(50, -110)).toBeNull()
  })
  it('reports usage over the season and recently', () => {
    const u = usageTrend(rb, 2026)
    expect(u.find((x) => x.label === 'Snap share').season).toBeCloseTo(0.65)
    expect(u.find((x) => x.label === 'Carries').last3).toBeCloseTo((15 + 12 + 14) / 3)
  })
  it('finds a database id for an ESPN name, suffix or not', () => {
    const index = { players: [{ id: 'a', n: 'Travis Etienne', t: 'NO' }, { id: 'b', n: 'Mike Williams', t: 'NYJ' }, { id: 'c', n: 'Mike Williams', t: 'PIT' }] }
    expect(findPlayerId(index, 'Travis Etienne Jr.', 'NO')).toBe('a')
    expect(findPlayerId(index, 'Mike Williams', 'PIT')).toBe('c')
    expect(findPlayerId(index, 'Mike Williams', 'KC')).toBeNull() // ambiguous
  })
})
