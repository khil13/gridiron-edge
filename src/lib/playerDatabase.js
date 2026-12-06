/**
 * playerDatabase.js — season totals, rates and splits from each player's
 * game-by-game record (players/*.json, built by
 * scripts/fetch-player-database.mjs from nflverse).
 *
 * Everything is computed from the games themselves, so a split is always
 * labelled with exactly which games it covers, and this season and last
 * season are never blended unless a row says so (the "last 15" row can run
 * back into last season, and its label shows where).
 */

import { normPropName } from './props.js'

// Loaded on demand: the index for search, one file per team for its players.
let indexPromise = null
export const loadPlayerIndex = () =>
  (indexPromise ??= import('../data/generated/players/index.json').then((m) => m.default).catch((err) => { indexPromise = null; throw err }))
const teamPromises = new Map()
export const loadTeamPlayers = (team) => {
  if (!teamPromises.has(team)) {
    teamPromises.set(team, import(`../data/generated/players/${team}.json`).then((m) => m.default).catch((err) => { teamPromises.delete(team); throw err }))
  }
  return teamPromises.get(team)
}

const META = new Set(['s', 'w', 't', 'o', 'h'])
const MEAN_KEYS = new Set(['ts', 'ays', 'snp'])
const safe = (a, b) => (b ? a / b : null)

/** NFL passer rating from completions, attempts, yards, touchdowns and interceptions. */
export function passerRating({ cmp = 0, att = 0, py = 0, ptd = 0, int = 0 }) {
  if (!att) return null
  const clamp = (x) => Math.max(0, Math.min(2.375, x))
  const a = clamp((cmp / att - 0.3) * 5)
  const b = clamp((py / att - 3) * 0.25)
  const c = clamp((ptd / att) * 20)
  const d = clamp(2.375 - (int / att) * 25)
  return ((a + b + c + d) / 6) * 100
}

/**
 * Totals and rates over a set of games.
 * @returns {{ games, totals, perGame, rates }}
 */
export function summarize(games) {
  const totals = {}
  const means = {}
  for (const g of games) {
    for (const [k, v] of Object.entries(g)) {
      if (META.has(k) || typeof v !== 'number') continue
      if (MEAN_KEYS.has(k)) (means[k] ??= []).push(v)
      else totals[k] = (totals[k] ?? 0) + v
    }
  }
  const n = games.length
  const t = (k) => totals[k] ?? 0
  const perGame = Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, n ? v / n : null]))
  const mean = (k) => (means[k]?.length ? means[k].reduce((a, b) => a + b, 0) / means[k].length : null)
  return {
    games: n,
    totals,
    perGame,
    rates: {
      compPct: safe(t('cmp'), t('att')),
      ypa: safe(t('py'), t('att')),
      rating: passerRating({ cmp: t('cmp'), att: t('att'), py: t('py'), ptd: t('ptd'), int: t('int') }),
      ypc: safe(t('ry'), t('car')),
      ypr: safe(t('rey'), t('rec')),
      catchRate: safe(t('rec'), t('tgt')),
      adot: safe(t('ray'), t('tgt')),
      yacPerRec: safe(t('yac'), t('rec')),
      tackles: t('tks') + t('tka'),
      targetShare: mean('ts'),
      airYardsShare: mean('ays'),
      snapPct: mean('snp')
    }
  }
}

/** Short label for which games a set covers, e.g. "2026 wk 8–12" or "2025 wk 16 – 2026 wk 12". */
export function coverage(games) {
  if (!games.length) return 'no games'
  const sorted = [...games].sort((a, b) => a.s - b.s || a.w - b.w)
  const first = sorted[0]
  const last = sorted.at(-1)
  return first.s === last.s ? `${first.s} wk ${first.w}–${last.w}` : `${first.s} wk ${first.w} – ${last.s} wk ${last.w}`
}

/**
 * The split rows for a player page: this season, last 5/10/15 (newest
 * games first, across seasons only when the row's label says so), home and
 * away this season, and last season.
 */
export function playerSplits(player, season) {
  const games = [...(player?.games ?? [])].sort((a, b) => b.s - a.s || b.w - a.w)
  const cur = games.filter((g) => g.s === season)
  const prior = games.filter((g) => g.s === season - 1)
  const row = (label, list) => ({ label, coverage: coverage(list), ...summarize(list) })
  return [
    row(`${season} season`, cur),
    row('Last 5', games.slice(0, 5)),
    row('Last 10', games.slice(0, 10)),
    row('Last 15', games.slice(0, 15)),
    row(`Home, ${season}`, cur.filter((g) => g.h === 1)),
    row(`Away, ${season}`, cur.filter((g) => g.h === 0)),
    row(`${season - 1} season`, prior)
  ].filter((r) => r.games > 0)
}

/** Every game against one opponent, both seasons, labelled. */
export function versusOpponent(player, opponent) {
  const list = (player?.games ?? []).filter((g) => g.o === opponent)
  return { label: `vs ${opponent}`, coverage: coverage(list), ...summarize(list), list }
}

export const positionGroup = (pos) =>
  pos === 'QB' ? 'QB' : pos === 'RB' || pos === 'FB' ? 'RB' : pos === 'WR' || pos === 'TE' ? 'REC' : 'DEF'

const f1 = (v) => (v == null ? '—' : v.toFixed(1))
const f0 = (v) => (v == null ? '—' : String(Math.round(v)))
const pct = (v) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)

/**
 * The columns shown for each position group. `from` reads a summarize()
 * result: per-game volume, season totals for touchdowns and red-zone
 * touches (labelled as totals), and rates.
 */
export const COLUMNS = {
  QB: [
    { label: 'Cmp-Att', from: (s) => `${f0(s.totals.cmp)}-${f0(s.totals.att)}` },
    { label: 'Cmp %', from: (s) => pct(s.rates.compPct) },
    { label: 'Pass yds/g', from: (s) => f1(s.perGame.py) },
    { label: 'Y/A', from: (s) => f1(s.rates.ypa) },
    { label: 'Pass TD', from: (s) => f0(s.totals.ptd ?? 0) },
    { label: 'INT', from: (s) => f0(s.totals.int ?? 0) },
    { label: 'Rating', from: (s) => f1(s.rates.rating) },
    { label: 'Sacks/g', from: (s) => f1(s.perGame.sk ?? 0) },
    { label: 'Air yds/att', from: (s) => f1(s.totals.att ? (s.totals.pay ?? 0) / s.totals.att : null) },
    { label: 'Rush yds/g', from: (s) => f1(s.perGame.ry ?? 0) },
    { label: 'Rush TD', from: (s) => f0(s.totals.rtd ?? 0) },
    { label: 'Snap %', from: (s) => pct(s.rates.snapPct) }
  ],
  RB: [
    { label: 'Car/g', from: (s) => f1(s.perGame.car ?? 0) },
    { label: 'Rush yds/g', from: (s) => f1(s.perGame.ry ?? 0) },
    { label: 'YPC', from: (s) => f1(s.rates.ypc) },
    { label: 'Rush TD', from: (s) => f0(s.totals.rtd ?? 0) },
    { label: 'Tgt/g', from: (s) => f1(s.perGame.tgt ?? 0) },
    { label: 'Rec/g', from: (s) => f1(s.perGame.rec ?? 0) },
    { label: 'Rec yds/g', from: (s) => f1(s.perGame.rey ?? 0) },
    { label: 'Rec TD', from: (s) => f0(s.totals.retd ?? 0) },
    { label: 'RZ carries', from: (s) => f0(s.totals.rzc ?? 0) },
    { label: 'Goal-line carries', from: (s) => f0(s.totals.glc ?? 0) },
    { label: 'Snap %', from: (s) => pct(s.rates.snapPct) }
  ],
  REC: [
    { label: 'Tgt/g', from: (s) => f1(s.perGame.tgt ?? 0) },
    { label: 'Rec/g', from: (s) => f1(s.perGame.rec ?? 0) },
    { label: 'Rec yds/g', from: (s) => f1(s.perGame.rey ?? 0) },
    { label: 'Y/R', from: (s) => f1(s.rates.ypr) },
    { label: 'TD', from: (s) => f0(s.totals.retd ?? 0) },
    { label: 'Target share', from: (s) => pct(s.rates.targetShare) },
    { label: 'Air yds/g', from: (s) => f1(s.perGame.ray ?? 0) },
    { label: 'aDOT', from: (s) => f1(s.rates.adot) },
    { label: 'YAC/rec', from: (s) => f1(s.rates.yacPerRec) },
    { label: 'RZ targets', from: (s) => f0(s.totals.rzt ?? 0) },
    { label: 'Snap %', from: (s) => pct(s.rates.snapPct) }
  ],
  DEF: [
    { label: 'Tackles/g', from: (s) => f1(s.games ? s.rates.tackles / s.games : null) },
    { label: 'Tackles', from: (s) => f0(s.rates.tackles) },
    { label: 'TFL', from: (s) => f0(s.totals.tfl ?? 0) },
    { label: 'Sacks', from: (s) => f1(s.totals.dsk ?? 0) },
    { label: 'QB hits', from: (s) => f0(s.totals.qbh ?? 0) },
    { label: 'Pressures', from: (s) => f0(s.totals.pr ?? 0) },
    { label: 'INT', from: (s) => f0(s.totals.dint ?? 0) },
    { label: 'Pass def.', from: (s) => f0(s.totals.pd ?? 0) },
    { label: 'Forced fum.', from: (s) => f0(s.totals.ff ?? 0) },
    { label: 'Snap %', from: (s) => pct(s.rates.snapPct) }
  ]
}

/** The columns of one game-log row for a position group. */
export const LOG_COLUMNS = {
  QB: [['Cmp-Att', (g) => `${g.cmp ?? 0}-${g.att ?? 0}`], ['Yds', (g) => g.py ?? 0], ['TD', (g) => g.ptd ?? 0], ['INT', (g) => g.int ?? 0], ['Sk', (g) => g.sk ?? 0], ['Rating', (g) => f1(passerRating(g))], ['Rush', (g) => `${g.car ?? 0}-${g.ry ?? 0}`], ['Snap', (g) => pct(g.snp)]],
  RB: [['Car', (g) => g.car ?? 0], ['Yds', (g) => g.ry ?? 0], ['TD', (g) => (g.rtd ?? 0) + (g.retd ?? 0)], ['Tgt', (g) => g.tgt ?? 0], ['Rec', (g) => g.rec ?? 0], ['Rec yds', (g) => g.rey ?? 0], ['RZ car', (g) => g.rzc ?? 0], ['Snap', (g) => pct(g.snp)]],
  REC: [['Tgt', (g) => g.tgt ?? 0], ['Rec', (g) => g.rec ?? 0], ['Yds', (g) => g.rey ?? 0], ['TD', (g) => g.retd ?? 0], ['Air yds', (g) => g.ray ?? 0], ['YAC', (g) => g.yac ?? 0], ['Tgt share', (g) => pct(g.ts)], ['Snap', (g) => pct(g.snp)]],
  DEF: [['Tkl', (g) => (g.tks ?? 0) + (g.tka ?? 0)], ['TFL', (g) => g.tfl ?? 0], ['Sacks', (g) => g.dsk ?? 0], ['QB hits', (g) => g.qbh ?? 0], ['Press.', (g) => g.pr ?? 0], ['INT', (g) => g.dint ?? 0], ['PD', (g) => g.pd ?? 0], ['Snap', (g) => pct(g.snp)]]
}

/**
 * A database id for a player named by ESPN (rosters) — same name key the
 * rest of the app matches on (suffixes ignored), on the same team, else the
 * only player with that name.
 */
export function findPlayerId(index, name, team) {
  if (!index?.players || !name) return null
  const key = normPropName(name)
  const same = index.players.filter((p) => normPropName(p.n) === key)
  return (same.find((p) => p.t === team) ?? (same.length === 1 ? same[0] : null))?.id ?? null
}
