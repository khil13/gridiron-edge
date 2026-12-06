/**
 * fetch-depth-charts.mjs — each team's current depth chart and head coach.
 *
 * Depth charts: nflverse's depth_charts release (ESPN's depth charts,
 * snapshotted daily). Only each team's latest snapshot is kept, grouped as
 * ESPN groups it — an offensive personnel package, a base defense, special
 * teams — with every slot's players in order.
 *
 * Head coach: nflverse/nfldata games.csv, the coach listed for the team's
 * most recent game this season.
 *
 * Writes src/data/generated/depth-charts.json (lazy-loaded by team pages).
 * Run daily. Usage: npm run depth-charts
 */

import { writeFileSync, readFileSync, existsSync } from 'node:fs'
import { dirname, resolve, join, basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES_URL, fetchCSV, releaseUrl, team as normTeam } from './lib/nflverse.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
const OUT = resolve(__dirname, '../src/data/generated/depth-charts.json')

function splitLine(line) {
  const out = []
  let field = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"') { if (line[i + 1] === '"') { field += '"'; i++ } else q = false } else field += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(field); field = '' }
    else if (c !== '\r') field += c
  }
  out.push(field)
  return out
}

async function fetchText(url) {
  const cacheDir = process.env.NFLVERSE_CACHE
  const cached = cacheDir ? join(cacheDir, basename(new URL(url).pathname)) : null
  if (cached && existsSync(cached)) return readFileSync(cached, 'utf8')
  const res = await fetch(url)
  if (res.status === 404) return null
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  const text = await res.text()
  if (cached) writeFileSync(cached, text)
  return text
}

const OFFENSE_ORDER = ['QB', 'RB', 'FB', 'WR', 'TE', 'LT', 'LG', 'C', 'RG', 'RT']
const offenseRank = (pos) => { const i = OFFENSE_ORDER.indexOf(pos); return i < 0 ? 99 : i }
const sideOf = (group) => (/special/i.test(group) ? 'special' : /\bD\b|defense|nickel|dime/i.test(group) ? 'defense' : 'offense')

async function main() {
  const games = await fetchCSV(GAMES_URL)
  const latestSeason = Math.max(...games.filter((g) => g.home_score !== 'NA' && g.home_score !== '').map((g) => Number(g.season)))

  let season = null
  let text = null
  for (const s of [latestSeason + 1, latestSeason]) {
    text = await fetchText(releaseUrl(`depth_charts/depth_charts_${s}.csv`))
    if (text) { season = s; break }
  }
  if (!text) throw new Error('No depth chart file for the current season')

  // Pass 1: each team's latest snapshot time. Pass 2: keep only those rows.
  const lines = text.split('\n')
  const header = splitLine(lines[0])
  const ix = Object.fromEntries(header.map((h, i) => [h, i]))
  for (const c of ['dt', 'team', 'player_name', 'gsis_id', 'pos_grp', 'pos_abb', 'pos_slot', 'pos_rank']) {
    if (ix[c] == null) throw new Error(`depth_charts_${season} is missing column "${c}"`)
  }
  const latest = {}
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue
    const r = splitLine(lines[i])
    const t = normTeam(r[ix.team])
    if (!latest[t] || r[ix.dt] > latest[t]) latest[t] = r[ix.dt]
  }
  const teams = {}
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue
    const r = splitLine(lines[i])
    const t = normTeam(r[ix.team])
    if (r[ix.dt] !== latest[t]) continue
    const tm = (teams[t] ??= { asOf: latest[t], groups: {} })
    const g = (tm.groups[r[ix.pos_grp]] ??= { name: r[ix.pos_grp], side: sideOf(r[ix.pos_grp]), slots: {} })
    const slot = Number(r[ix.pos_slot])
    const sl = (g.slots[slot] ??= { pos: r[ix.pos_abb], players: [] })
    sl.players.push({ rank: Number(r[ix.pos_rank]), name: r[ix.player_name], id: r[ix.gsis_id] || null })
  }
  for (const tm of Object.values(teams)) {
    tm.groups = Object.values(tm.groups)
      .sort((a, b) => ['offense', 'defense', 'special'].indexOf(a.side) - ['offense', 'defense', 'special'].indexOf(b.side))
      .map((g) => ({
        name: g.name,
        side: g.side,
        // Offense reads QB, backs, receivers, line; ESPN's own slot order
        // (formation left to right) stands elsewhere.
        slots: Object.entries(g.slots).sort(([a, sa], [b, sb]) => (g.side === 'offense' ? offenseRank(sa.pos) - offenseRank(sb.pos) : 0) || Number(a) - Number(b))
          .map(([, s]) => ({ pos: s.pos, players: s.players.sort((a, b) => a.rank - b.rank).map(({ name, id }) => (id ? { name, id } : { name })) }))
      }))
  }

  // Head coach: the coach on record for each team's latest game.
  const coaches = {}
  for (const g of games) {
    if (Number(g.season) !== latestSeason || g.home_score === 'NA' || g.home_score === '') continue
    for (const [side, coach] of [['home_team', g.home_coach], ['away_team', g.away_coach]]) {
      const t = normTeam(g[side])
      if (!coach || coach === 'NA') continue
      if (!coaches[t] || g.gameday >= coaches[t].date) coaches[t] = { name: coach, date: g.gameday }
    }
  }
  for (const [t, c] of Object.entries(coaches)) (teams[t] ??= { asOf: null, groups: [] }).coach = c.name

  const payload = {
    generatedAt: new Date().toISOString(),
    source: `nflverse depth_charts release (ESPN depth charts, latest daily snapshot per team), ${season}; head coaches from nflverse/nfldata games.csv`,
    season,
    teams
  }
  const prev = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null
  if (prev && JSON.stringify({ ...prev, generatedAt: null }) === JSON.stringify({ ...payload, generatedAt: null })) {
    console.log('depth-charts.json: unchanged')
    return
  }
  writeFileSync(OUT, JSON.stringify(payload) + '\n')
  console.log(`Wrote ${OUT}: ${Object.keys(teams).length} teams, season ${season}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
