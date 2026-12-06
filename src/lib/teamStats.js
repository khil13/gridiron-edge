/**
 * teamStats.js — the full team stat table (team-stats.json, built from
 * nflverse play-by-play by scripts/fetch-team-efficiency.mjs), with league
 * ranks, for the team page and the Compare view.
 *
 * Every number is an official-style count from the play-by-play of
 * regular-season games, labelled with its season and the week it runs
 * through. This season and last season are kept apart, never blended.
 */

import TEAM_STATS from '../data/generated/team-stats.json'

const pct = (v) => (v == null ? '—' : `${(v * 100).toFixed(1)}%`)
const n1 = (v) => (v == null ? '—' : v.toFixed(1))
const n2 = (v) => (v == null ? '—' : v.toFixed(2))
const epa = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(3)}`)
const clock = (s) => (s == null ? '—' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`)

/**
 * better: which direction is good for THIS team — 'high' or 'low'.
 * Rank 1 is always the best in the league on that stat.
 */
export const TEAM_STAT_DEFS = {
  offense: [
    { key: 'pointsPerGame', label: 'Points per game', fmt: n1, better: 'high' },
    { key: 'yardsPerGame', label: 'Total yards per game', fmt: n1, better: 'high' },
    { key: 'passYardsPerGame', label: 'Passing yards per game (net)', fmt: n1, better: 'high' },
    { key: 'rushYardsPerGame', label: 'Rushing yards per game', fmt: n1, better: 'high' },
    { key: 'yardsPerPlay', label: 'Yards per play', fmt: n2, better: 'high' },
    { key: 'thirdDownPct', label: 'Third-down conversion', fmt: pct, better: 'high' },
    { key: 'fourthDownPct', label: 'Fourth-down conversion', fmt: pct, better: 'high', note: (t) => `${t.offense.fourthDownAttempts} attempts` },
    { key: 'redZoneTdPct', label: 'Red-zone touchdown rate', fmt: pct, better: 'high' },
    { key: 'turnoversPerGame', label: 'Turnovers per game', fmt: n2, better: 'low' },
    { key: 'timeOfPossession', label: 'Time of possession', fmt: clock, better: 'high' },
    { key: 'explosivePlaysPerGame', label: 'Explosive plays per game', fmt: n1, better: 'high' },
    { key: 'epaPerGame', label: 'Offensive EPA per game', fmt: n1, better: 'high' },
    { key: 'epaPerPlay', label: 'EPA per play', fmt: epa, better: 'high' },
    { key: 'successRate', label: 'Success rate', fmt: pct, better: 'high' },
    { key: 'pointsPerDrive', label: 'Points per drive', fmt: n2, better: 'high' },
    { key: 'sacksTakenPerGame', label: 'Sacks taken per game', fmt: n2, better: 'low' }
  ],
  defense: [
    { key: 'pointsAllowedPerGame', label: 'Points allowed per game', fmt: n1, better: 'low' },
    { key: 'yardsAllowedPerGame', label: 'Total yards allowed per game', fmt: n1, better: 'low' },
    { key: 'passYardsAllowedPerGame', label: 'Passing yards allowed per game', fmt: n1, better: 'low' },
    { key: 'rushYardsAllowedPerGame', label: 'Rushing yards allowed per game', fmt: n1, better: 'low' },
    { key: 'yardsPerPlayAllowed', label: 'Yards per play allowed', fmt: n2, better: 'low' },
    { key: 'sacksPerGame', label: 'Sacks per game', fmt: n2, better: 'high' },
    { key: 'takeawaysPerGame', label: 'Takeaways per game', fmt: n2, better: 'high' },
    { key: 'thirdDownPctAllowed', label: 'Third-down conversions allowed', fmt: pct, better: 'low' },
    { key: 'fourthDownPctAllowed', label: 'Fourth-down conversions allowed', fmt: pct, better: 'low' },
    { key: 'redZoneTdPctAllowed', label: 'Red-zone touchdown rate allowed', fmt: pct, better: 'low' },
    { key: 'epaPerGame', label: 'Defensive EPA per game', fmt: n1, better: 'low' },
    { key: 'epaPerPlay', label: 'EPA per play allowed', fmt: epa, better: 'low' },
    { key: 'successRate', label: 'Success rate allowed', fmt: pct, better: 'low' },
    { key: 'pressuresPerDropback', label: 'Pressures per dropback', fmt: pct, better: 'high' },
    { key: 'explosivePlaysAllowedPerGame', label: 'Explosive plays allowed per game', fmt: n1, better: 'low' }
  ],
  // How a team plays rather than how well: no better or worse, so rank 1
  // is simply the most (better: null).
  tendencies: [
    { key: 'dropbackRate', label: 'Dropback rate (all plays)', fmt: pct, better: null },
    { key: 'neutralDropbackRate', label: 'Dropback rate, neutral situations', fmt: pct, better: null },
    { key: 'earlyDownDropbackRate', label: 'Dropback rate, 1st and 2nd down', fmt: pct, better: null },
    { key: 'passRateOverExpected', label: 'Pass rate over expected (neutral)', fmt: (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(1)} pts`), better: null },
    { key: 'deepPassRate', label: 'Deep passes (20+ air yards)', fmt: pct, better: null },
    { key: 'airYardsPerAttempt', label: 'Air yards per attempt', fmt: n1, better: null },
    { key: 'playActionRate', label: 'Play action (share of dropbacks)', fmt: pct, better: null },
    { key: 'screenRate', label: 'Screens (share of dropbacks)', fmt: pct, better: null },
    { key: 'rpoRate', label: 'RPOs (share of plays)', fmt: pct, better: null },
    { key: 'motionRate', label: 'Motion (share of plays)', fmt: pct, better: null },
    { key: 'shotgunRate', label: 'Shotgun', fmt: pct, better: null },
    { key: 'noHuddleRate', label: 'No huddle', fmt: pct, better: null },
    { key: 'playsPerGame', label: 'Offensive plays per game', fmt: n1, better: null },
    { key: 'blitzRate', label: 'Defense: blitz rate', fmt: pct, better: null },
    { key: 'boxDefendersVsRun', label: 'Defense: men in the box vs runs', fmt: n2, better: null }
  ]
}

/** League rank (1 = best) of every team on every stat, for one season. */
export function rankSeason(table) {
  const ranks = {}
  for (const [side, defs] of Object.entries(TEAM_STAT_DEFS)) {
    for (const d of defs) {
      const vals = Object.entries(table).map(([abbr, t]) => [abbr, t[side]?.[d.key]]).filter(([, v]) => v != null)
      for (const [abbr, v] of vals) {
        const better = vals.filter(([, w]) => (d.better === 'low' ? w < v : w > v)).length
        ;((ranks[abbr] ??= {})[`${side}.${d.key}`] = better + 1)
      }
    }
  }
  return ranks
}

/**
 * One team's full table for a season, with ranks and the same stat last
 * season beside it (separately, never blended).
 *
 * @returns {{ season, games, throughWeek, prior: { season, games } | null,
 *   sides: { offense: Row[], defense: Row[] } } | null}
 *   Row: { key, label, value, display, rank, priorValue, priorDisplay, priorRank, note }
 */
export function teamStatTable(abbr, { season, file = TEAM_STATS } = {}) {
  const s = season ?? file?.latestSeason
  const table = file?.seasons?.[s]
  const t = table?.[abbr]
  if (!t) return null
  const ranks = rankSeason(table)
  const priorTable = file.seasons?.[s - 1]
  const pt = priorTable?.[abbr]
  const priorRanks = pt ? rankSeason(priorTable) : {}
  const sides = {}
  for (const [side, defs] of Object.entries(TEAM_STAT_DEFS)) {
    sides[side] = defs.map((d) => {
      const value = t[side]?.[d.key] ?? null
      const priorValue = pt?.[side]?.[d.key] ?? null
      return {
        key: d.key,
        label: d.label,
        better: d.better,
        value,
        display: d.fmt(value),
        rank: ranks[abbr]?.[`${side}.${d.key}`] ?? null,
        priorValue,
        priorDisplay: pt ? d.fmt(priorValue) : null,
        priorRank: priorRanks[abbr]?.[`${side}.${d.key}`] ?? null,
        note: d.note ? d.note(t) : null
      }
    })
  }
  return {
    season: Number(s),
    games: t.games,
    throughWeek: t.throughWeek,
    prior: pt ? { season: Number(s) - 1, games: pt.games } : null,
    teams: Object.keys(table).length,
    sides
  }
}

export const TEAM_STATS_META = { generatedAt: TEAM_STATS?.generatedAt ?? null, source: TEAM_STATS?.source ?? null, definitions: TEAM_STATS?.definitions ?? {} }
