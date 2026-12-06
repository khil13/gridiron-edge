/**
 * propResearch.js — how a player's real games stack up against a prop line.
 *
 * Hit rates here describe the past, nothing more: how often he went over
 * a line in a given set of games. They are NOT a recommendation — a player
 * who cleared a number in four of his last five can easily be priced at or
 * past that already — and the research panel says so. Every set of games
 * is labelled with exactly which games it covers (playerDatabase.js).
 */

import { coverage } from './playerDatabase.js'
import { impliedProb, devig } from './odds.js'

/** Prop markets by position group; `value(g)` reads one game from players/*.json. */
export const PROP_MARKETS = {
  QB: [
    { key: 'py', label: 'Passing yards', value: (g) => g.py ?? 0 },
    { key: 'ptd', label: 'Passing touchdowns', value: (g) => g.ptd ?? 0 },
    { key: 'att', label: 'Passing attempts', value: (g) => g.att ?? 0 },
    { key: 'cmp', label: 'Passing completions', value: (g) => g.cmp ?? 0 },
    { key: 'int', label: 'Interceptions thrown', value: (g) => g.int ?? 0 },
    { key: 'ry', label: 'Rushing yards', value: (g) => g.ry ?? 0 },
    { key: 'car', label: 'Rushing attempts', value: (g) => g.car ?? 0 },
    { key: 'td', label: 'Anytime touchdown (rush or receive)', value: (g) => (g.rtd ?? 0) + (g.retd ?? 0), yesNo: true }
  ],
  RB: [
    { key: 'ry', label: 'Rushing yards', value: (g) => g.ry ?? 0 },
    { key: 'car', label: 'Rushing attempts', value: (g) => g.car ?? 0 },
    { key: 'rey', label: 'Receiving yards', value: (g) => g.rey ?? 0 },
    { key: 'rec', label: 'Receptions', value: (g) => g.rec ?? 0 },
    { key: 'rr', label: 'Rushing + receiving yards', value: (g) => (g.ry ?? 0) + (g.rey ?? 0) },
    { key: 'td', label: 'Anytime touchdown', value: (g) => (g.rtd ?? 0) + (g.retd ?? 0), yesNo: true }
  ],
  REC: [
    { key: 'rey', label: 'Receiving yards', value: (g) => g.rey ?? 0 },
    { key: 'rec', label: 'Receptions', value: (g) => g.rec ?? 0 },
    { key: 'retd', label: 'Receiving touchdowns', value: (g) => g.retd ?? 0 },
    { key: 'rr', label: 'Rushing + receiving yards', value: (g) => (g.ry ?? 0) + (g.rey ?? 0) },
    { key: 'td', label: 'Anytime touchdown', value: (g) => (g.rtd ?? 0) + (g.retd ?? 0), yesNo: true }
  ],
  DEF: [
    { key: 'tk', label: 'Tackles + assists', value: (g) => (g.tks ?? 0) + (g.tka ?? 0) },
    { key: 'dsk', label: 'Sacks', value: (g) => g.dsk ?? 0 },
    { key: 'dint', label: 'Interceptions', value: (g) => g.dint ?? 0, yesNo: true }
  ]
}

/** A sensible starting line for the input: half a point under/over his season average (yes/no markets use 0.5). */
export function startingLine(market, games) {
  if (market.yesNo) return 0.5
  const vals = games.map(market.value)
  if (!vals.length) return 0.5
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length
  return Math.max(0.5, Math.floor(avg) + 0.5)
}

/** Over/under/push counts and the average and median over a set of games. */
export function hitRate(games, market, line) {
  const vals = games.map(market.value)
  const over = vals.filter((v) => v > line).length
  const under = vals.filter((v) => v < line).length
  const push = vals.length - over - under
  const sorted = [...vals].sort((a, b) => a - b)
  const median = sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null
  return {
    games: vals.length,
    over,
    under,
    push,
    overPct: over + under ? over / (over + under) : null,
    average: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
    median,
    values: vals
  }
}

/** The research rows for one player, market and line. */
export function researchRows(player, season, market, line, opponent = null) {
  const games = [...(player?.games ?? [])].sort((a, b) => b.s - a.s || b.w - a.w)
  const cur = games.filter((g) => g.s === season)
  const sets = [
    [`${season} season`, cur],
    ['Last 5', games.slice(0, 5)],
    ['Last 10', games.slice(0, 10)],
    ['Last 15', games.slice(0, 15)],
    [`Home, ${season}`, cur.filter((g) => g.h === 1)],
    [`Away, ${season}`, cur.filter((g) => g.h === 0)],
    ...(opponent ? [[`vs ${opponent}, ${season - 1}–${season}`, games.filter((g) => g.o === opponent)]] : []),
    [`${season - 1} season`, games.filter((g) => g.s === season - 1)]
  ]
  return sets.filter(([, list]) => list.length).map(([label, list]) => ({ label, coverage: coverage(list), ...hitRate(list, market, line) }))
}

/** Usage trend: last 5 games against the season, for the opportunities behind the market. */
export function usageTrend(player, season) {
  const games = [...(player?.games ?? [])].sort((a, b) => b.s - a.s || b.w - a.w)
  const cur = games.filter((g) => g.s === season)
  const last5 = games.slice(0, 5)
  const avg = (list, f) => {
    const v = list.map(f).filter((x) => x != null)
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
  }
  const metrics = [
    ['Snap share', (g) => g.snp ?? null, 'pct'],
    ['Pass attempts', (g) => (g.att != null ? g.att : null), 'n'],
    ['Carries', (g) => g.car ?? 0, 'n'],
    ['Targets', (g) => g.tgt ?? 0, 'n'],
    ['Target share', (g) => g.ts ?? null, 'pct'],
    ['Red-zone touches', (g) => (g.rzc ?? 0) + (g.rzt ?? 0), 'n']
  ]
  return metrics
    .map(([label, f, kind]) => ({ label, kind, season: avg(cur, f), last5: avg(last5, f), last3: avg(games.slice(0, 3), f) }))
    .filter((m) => (m.season ?? 0) > 0 || (m.last5 ?? 0) > 0)
}

/** Implied and no-vig probability of the over and under from the prices entered. */
export function priceView(overOdds, underOdds) {
  const o = Number(overOdds)
  const u = Number(underOdds)
  const valid = (x) => Number.isFinite(x) && Math.abs(x) >= 100
  if (!valid(o) || !valid(u)) return null
  const { probs } = devig([o, u])
  return { overImplied: impliedProb(o), underImplied: impliedProb(u), overNoVig: probs[0], underNoVig: probs[1] }
}

/** Which position-stat the opponent's defense is ranked on for this market (team-defense.json keys). */
export const DEFENSE_SPOT_FOR = {
  QB: { py: 'QB.passingYards', ry: 'QB.rushingYards' },
  RB: { ry: 'RB.rushingYards', rey: 'RB.receivingYards', rec: 'RB.receptions', rr: 'RB.rushingYards' },
  REC: { rey: '{POS}.receivingYards', rec: '{POS}.receptions', rr: '{POS}.receivingYards' }
}
