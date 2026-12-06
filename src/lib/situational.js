/**
 * situational.js — how a team has done in particular situations, and
 * against the opponents two teams have both played.
 *
 * All from real finished games (game-history.json, nflverse), each split
 * with its own sample size, straight up and against the closing line.
 * "This season" and "last three seasons" are separate rows, never blended.
 */

import { TEAMS } from '../data/teams.js'
import { isDivisional, marginFor, pointsFor, pointsAgainst, atsResidFor, totalResid } from './divisional.js'

const sameConference = (a, b) => TEAMS[a] && TEAMS[b] && TEAMS[a].conference === TEAMS[b].conference

function blank() {
  return { games: 0, su: { w: 0, l: 0, t: 0 }, ats: { w: 0, l: 0, p: 0 }, ou: { o: 0, u: 0, p: 0 }, pf: 0, pa: 0, withLine: 0, withTotal: 0 }
}
function add(rec, g, team) {
  rec.games++
  const m = marginFor(g, team)
  if (m > 0) rec.su.w++; else if (m < 0) rec.su.l++; else rec.su.t++
  rec.pf += pointsFor(g, team)
  rec.pa += pointsAgainst(g, team)
  const ar = atsResidFor(g, team)
  if (ar != null) { rec.withLine++; if (ar > 0) rec.ats.w++; else if (ar < 0) rec.ats.l++; else rec.ats.p++ }
  const tr = totalResid(g)
  if (tr != null) { rec.withTotal++; if (tr > 0) rec.ou.o++; else if (tr < 0) rec.ou.u++; else rec.ou.p++ }
}
const finish = (r) => ({ ...r, avgFor: r.games ? r.pf / r.games : null, avgAgainst: r.games ? r.pa / r.games : null })

/** Each team's win percentage in a season, from that season's regular-season results. */
export function seasonRecords(games, season) {
  const rec = {}
  for (const g of games) {
    if (g.season !== season || g.postseason) continue
    for (const t of [g.home, g.away]) {
      const r = (rec[t] ??= { w: 0, l: 0, t: 0 })
      const m = marginFor(g, t)
      if (m > 0) r.w++; else if (m < 0) r.l++; else r.t++
    }
  }
  return Object.fromEntries(Object.entries(rec).map(([t, r]) => [t, (r.w + 0.5 * r.t) / Math.max(1, r.w + r.l + r.t)]))
}

/** The situations, each a test on one game from `team`'s side (prev = its previous game that season). */
export const SITUATIONS = [
  { key: 'all', label: 'All games', test: () => true },
  { key: 'home', label: 'At home', test: (g, t) => g.home === t && !g.neutral },
  { key: 'away', label: 'On the road', test: (g, t) => g.away === t && !g.neutral },
  { key: 'division', label: 'Division games', test: (g) => isDivisional(g.home, g.away) },
  { key: 'conference', label: 'Conference games (incl. division)', test: (g) => sameConference(g.home, g.away) },
  { key: 'nonconf', label: 'Non-conference games', test: (g) => !sameConference(g.home, g.away) },
  { key: 'shortRest', label: 'Short rest (6 days or fewer)', test: (g, t) => { const r = g.home === t ? g.homeRest : g.awayRest; return r != null && r <= 6 } },
  { key: 'offBye', label: 'Off a bye (13+ days)', test: (g, t) => { const r = g.home === t ? g.homeRest : g.awayRest; return r != null && r >= 13 } },
  { key: 'restEdge', label: 'More rest than the opponent', test: (g, t) => { const r = g.home === t ? g.homeRest : g.awayRest; const o = g.home === t ? g.awayRest : g.homeRest; return r != null && o != null && r > o } },
  { key: 'b2bRoad', label: 'Second straight road game', test: (g, t, prev) => g.away === t && !g.neutral && prev && prev.away === t && !prev.neutral },
  { key: 'vsWinning', label: 'vs teams with a winning record', test: (g, t, prev, wp) => (wp[g.home === t ? g.away : g.home] ?? 0) > 0.5 },
  { key: 'vsLosing', label: 'vs teams with a losing record', test: (g, t, prev, wp) => (wp[g.home === t ? g.away : g.home] ?? 1) < 0.5 },
  { key: 'favorite', label: 'As the favourite', test: (g, t) => g.spread != null && g.spread !== 0 && (g.spread > 0) === (g.home === t) },
  { key: 'underdog', label: 'As the underdog', test: (g, t) => g.spread != null && g.spread !== 0 && (g.spread > 0) !== (g.home === t) }
]

/**
 * One team's record in every situation, for a span of seasons (regular
 * season only). Winning/losing opponents are judged by each opponent's
 * record in that same season (to date for the current one).
 */
export function situationalSplits(games, team, fromSeason, toSeason) {
  const out = Object.fromEntries(SITUATIONS.map((s) => [s.key, blank()]))
  for (let season = fromSeason; season <= toSeason; season++) {
    const wp = seasonRecords(games, season)
    const list = games.filter((g) => g.season === season && !g.postseason && (g.home === team || g.away === team))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
    list.forEach((g, i) => {
      const prev = i > 0 ? list[i - 1] : null
      for (const s of SITUATIONS) if (s.test(g, team, prev, wp)) add(out[s.key], g, team)
    })
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, finish(v)]))
}

/**
 * Opponents both teams have played this season (regular season), with
 * each team's results against them and the average margin.
 */
export function commonOpponents(games, a, b, season) {
  const list = games.filter((g) => g.season === season && !g.postseason)
  const vs = (team) => {
    const m = new Map()
    for (const g of list) {
      if (g.home !== team && g.away !== team) continue
      const opp = g.home === team ? g.away : g.home
      if (opp === a || opp === b) continue
      ;(m.get(opp) ?? m.set(opp, []).get(opp)).push(g)
    }
    return m
  }
  const va = vs(a)
  const vb = vs(b)
  const rows = []
  for (const [opp, ga] of va) {
    const gb = vb.get(opp)
    if (!gb) continue
    const margin = (team, gs) => gs.reduce((s, g) => s + marginFor(g, team), 0) / gs.length
    rows.push({ opp, a: ga, b: gb, aMargin: margin(a, ga), bMargin: margin(b, gb) })
  }
  rows.sort((x, y) => x.opp.localeCompare(y.opp))
  const avg = (k) => (rows.length ? rows.reduce((s, r) => s + r[k], 0) / rows.length : null)
  return { rows, aAvg: avg('aMargin'), bAvg: avg('bMargin') }
}
