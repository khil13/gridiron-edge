/**
 * fetch-player-database.mjs — every player's game-by-game record for this
 * season and last, for the player pages.
 *
 * Sources (all nflverse, all official or charted data, nothing estimated):
 *   stats_player_week   box-score stats per player per game: passing,
 *                       rushing, receiving (with air yards, YAC, target and
 *                       air-yards share) and defense (tackles, TFL, sacks,
 *                       QB hits, interceptions, passes defended, forced
 *                       fumbles)
 *   snap_counts         Pro Football Reference offensive/defensive snap share
 *   pfr_advstats (def)  Pro Football Reference charted QB pressures
 *   pbp                 red-zone (inside the 20) and goal-line (inside the 5)
 *                       carries and targets, this season
 *
 * Regular season only; postseason games are left out of every number and
 * the page says so. Route participation is not published for this season
 * (nflverse's participation data stops earlier), so it is not shown.
 *
 * Writes src/data/generated/players/index.json (search) and one file per
 * team (players/BUF.json, ...) holding each player's games, loaded only
 * when that team's or player's page opens. Run with the player stats.
 *
 * Usage: npm run player-database   (NFLVERSE_CACHE=dir keeps downloads locally)
 */

import { writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchCSV, fetchGzCSV, releaseUrl, requireColumns, team as normTeam, num } from './lib/nflverse.mjs'
import { normPropName } from '../src/lib/props.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/generated/players')
const SKILL = new Set(['QB', 'RB', 'FB', 'WR', 'TE'])
const DEF = new Set(['DE', 'DT', 'NT', 'DL', 'LB', 'ILB', 'OLB', 'MLB', 'CB', 'S', 'FS', 'SS', 'DB', 'SAF', 'EDGE'])

/** Box-score fields kept per game, under short keys. Zeros are dropped to keep the files small. */
const FIELDS = {
  cmp: 'completions', att: 'attempts', py: 'passing_yards', ptd: 'passing_tds', int: 'passing_interceptions',
  sk: 'sacks_suffered', pay: 'passing_air_yards', pepa: 'passing_epa',
  car: 'carries', ry: 'rushing_yards', rtd: 'rushing_tds', repa: 'rushing_epa',
  tgt: 'targets', rec: 'receptions', rey: 'receiving_yards', retd: 'receiving_tds', ray: 'receiving_air_yards', yac: 'receiving_yards_after_catch',
  ts: 'target_share', ays: 'air_yards_share',
  fl: 'fumbles_lost_total',
  tks: 'def_tackles_solo', tka: 'def_tackle_assists', tfl: 'def_tackles_for_loss', dsk: 'def_sacks', qbh: 'def_qb_hits',
  dint: 'def_interceptions', pd: 'def_pass_defended', ff: 'def_fumbles_forced'
}
const SHARES = new Set(['ts', 'ays'])

async function season(seasonYear) {
  const stats = await fetchCSV(releaseUrl(`stats_player/stats_player_week_${seasonYear}.csv`), { optional: true })
  if (!stats?.length) return null
  requireColumns(stats, ['player_id', 'player_display_name', 'position', 'week', 'season_type', 'game_id', 'team', 'opponent_team', ...Object.values(FIELDS)], `stats_player_week_${seasonYear}`)

  // Snap share and pressures are keyed by name and team in their sources.
  const snaps = new Map()
  const snapRows = await fetchCSV(releaseUrl(`snap_counts/snap_counts_${seasonYear}.csv`), { optional: true }).catch(() => null)
  for (const r of snapRows ?? []) {
    if (r.game_type !== 'REG') continue
    const pct = Math.max(num(r.offense_pct) ?? 0, num(r.defense_pct) ?? 0)
    snaps.set(`${normPropName(r.player)}|${normTeam(r.team)}|${r.week}`, { off: num(r.offense_pct), def: num(r.defense_pct), pct })
  }
  const pressures = new Map()
  const defRows = await fetchCSV(releaseUrl(`pfr_advstats/advstats_week_def_${seasonYear}.csv`), { optional: true }).catch(() => null)
  for (const r of defRows ?? []) {
    if (r.game_type !== 'REG') continue
    pressures.set(`${normPropName(r.pfr_player_name)}|${normTeam(r.team)}|${r.week}`, num(r.def_pressures))
  }

  const players = {}
  for (const r of stats) {
    if (r.season_type !== 'REG') continue
    const pos = r.position
    if (!SKILL.has(pos) && !DEF.has(pos)) continue
    const team = normTeam(r.team)
    const week = Number(r.week)
    const homeCode = normTeam(r.game_id.split('_').at(-1))
    const g = { s: seasonYear, w: week, t: team, o: normTeam(r.opponent_team), h: team === homeCode ? 1 : 0 }
    for (const [k, col] of Object.entries(FIELDS)) {
      const v = num(r[col])
      if (v) g[k] = SHARES.has(k) ? Math.round(v * 1000) / 1000 : Math.round(v * 100) / 100
    }
    const nameKey = normPropName(r.player_display_name)
    const snap = snaps.get(`${nameKey}|${team}|${week}`)
    if (snap) g.snp = Math.round((DEF.has(pos) ? snap.def ?? snap.pct : snap.off ?? snap.pct) * 1000) / 1000
    const pr = pressures.get(`${nameKey}|${team}|${week}`)
    if (pr) g.pr = pr
    const p = (players[r.player_id] ??= { id: r.player_id, name: r.player_display_name, position: pos === 'FB' ? 'RB' : pos, games: [] })
    p.games.push(g)
  }
  return players
}

/** Red-zone and goal-line carries and targets per player per week, from play-by-play. */
async function redZone(seasonYear) {
  const rows = await fetchGzCSV(releaseUrl(`pbp/play_by_play_${seasonYear}.csv.gz`), { optional: true })
  if (!rows) return null
  requireColumns(rows, ['season_type', 'week', 'rusher_player_id', 'receiver_player_id', 'rush_attempt', 'pass_attempt', 'yardline_100', 'two_point_attempt', 'qb_kneel'], `play_by_play_${seasonYear}`)
  const out = new Map()
  const add = (id, week, key) => {
    if (!id || id === 'NA') return
    const k = `${id}|${week}`
    const e = out.get(k) ?? {}
    e[key] = (e[key] ?? 0) + 1
    out.set(k, e)
  }
  for (const r of rows) {
    if (r.season_type !== 'REG' || r.two_point_attempt === '1' || r.qb_kneel === '1') continue
    const yl = num(r.yardline_100)
    if (yl == null || yl > 20) continue
    if (r.rush_attempt === '1') { add(r.rusher_player_id, r.week, 'rzc'); if (yl <= 5) add(r.rusher_player_id, r.week, 'glc') }
    if (r.pass_attempt === '1' && r.receiver_player_id) { add(r.receiver_player_id, r.week, 'rzt'); if (yl <= 5) add(r.receiver_player_id, r.week, 'glt') }
  }
  return out
}

async function main() {
  const clockYear = new Date().getFullYear()
  let latest = null
  let current = null
  for (const y of [clockYear + 1, clockYear, clockYear - 1]) {
    current = await season(y)
    if (current) { latest = y; break }
  }
  if (!latest) throw new Error('No weekly player stats found for any recent season.')
  const prior = await season(latest - 1)

  for (const [year, table] of [[latest, current], [latest - 1, prior]]) {
    const rz = await redZone(year).catch((err) => { console.warn(`::warning::No red-zone counts for ${year} (${err.message})`); return null })
    if (!rz || !table) continue
    for (const p of Object.values(table)) {
      for (const g of p.games) Object.assign(g, rz.get(`${p.id}|${g.w}`) ?? {})
    }
  }

  // One record per player: this season's games and last season's.
  const all = new Map()
  for (const table of [prior, current]) {
    for (const p of Object.values(table ?? {})) {
      const e = all.get(p.id) ?? { id: p.id, name: p.name, position: p.position, games: [] }
      e.name = p.name
      e.position = p.position
      e.games.push(...p.games)
      all.set(p.id, e)
    }
  }
  const generatedAt = new Date().toISOString()
  rmSync(OUT, { recursive: true, force: true })
  mkdirSync(OUT, { recursive: true })
  const byTeam = {}
  const index = []
  for (const p of all.values()) {
    p.games.sort((a, b) => a.s - b.s || a.w - b.w)
    const last = p.games.at(-1)
    const team = last.t
    const thisSeason = p.games.filter((g) => g.s === latest).length
    ;((byTeam[team] ??= {})[p.id] = { ...p, team })
    index.push({ id: p.id, n: p.name, p: p.position, t: team, g: thisSeason, cur: last.s === latest ? 1 : 0 })
  }
  for (const [team, players] of Object.entries(byTeam)) {
    writeFileSync(resolve(OUT, `${team}.json`), JSON.stringify({ team, season: latest, generatedAt, players }) + '\n')
  }
  index.sort((a, b) => a.n.localeCompare(b.n))
  writeFileSync(resolve(OUT, 'index.json'), JSON.stringify({
    generatedAt,
    season: latest,
    priorSeason: latest - 1,
    source: 'nflverse stats_player_week, snap_counts (Pro Football Reference), pfr_advstats, play-by-play; regular season only',
    players: index
  }) + '\n')
  console.log(`Wrote ${index.length} players across ${Object.keys(byTeam).length} teams (${latest} and ${latest - 1})`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
