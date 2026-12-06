/**
 * fetch-team-efficiency.mjs — real team-level advanced metrics, from
 * nflverse's play-by-play release.
 *
 * nflverse (https://github.com/nflverse/nflverse-data) publishes a full
 * play-by-play file per season (`pbp` release), the same source nflfastR
 * and most public NFL analytics write-ups are built from, with EPA and
 * success already computed per play — no need to re-derive either from
 * scratch, and no risk of this script's own version disagreeing with the
 * community-standard numbers. Confirmed live against the real 2025 and
 * 2026 files (372 columns, ~49k rows for a full season) before writing
 * this: the exact column names and value conventions below (REG/POST
 * strings, '0'/'1' flag strings, fixed_drive_result's string vocabulary)
 * are what the file actually contains, not assumed from memory.
 *
 * Aggregated per team per season:
 *   - EPA/play, offense and defense (the single most standard efficiency
 *     number in modern NFL analytics — points of win-probability-adjusted
 *     value per snap, which already nets out garbage-time inflation the
 *     way a raw yards-per-play number does not)
 *   - success rate, offense and defense (nflverse's own down-and-distance-
 *     adjusted definition, not reimplemented here)
 *   - explosive-play rate (rush >= 10 yards or pass >= 20 yards — a
 *     standard "chunk play" threshold, documented here so the definition
 *     is auditable rather than a black box)
 *   - red-zone touchdown rate (of drives that actually reached the red
 *     zone, not all drives — using nflverse's own fixed_drive_result
 *     rather than re-deriving "did this drive score" from raw plays)
 *   - third-down conversion rate
 *   - turnover rate (interceptions + lost fumbles per offensive play)
 *   - pace (offensive plays per game)
 *
 * Deliberately NOT included: pressure rate, coverage grades, offensive-
 * line grades. Those are real, useful numbers — but they come from
 * charting data (PFF and similar) this app has no access to, and nflverse's
 * own public pbp release does not carry them. Nothing here is estimated
 * to fill that gap.
 *
 * Run:  npm run team-efficiency
 * Output: src/data/generated/team-efficiency.json, bundled into the app
 * at build time like every other generated file — no runtime fetch.
 */

import { writeFileSync, mkdirSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))

const seasonUrl = (season) =>
  `https://github.com/nflverse/nflverse-data/releases/download/pbp/play_by_play_${season}.csv.gz`

/** nflverse's team codes that don't match this app's own (see playerData.js's ABBR). */
const TEAM_ABBR = { JAX: 'JAC' }
const normTeam = (t) => TEAM_ABBR[t] || t

/** Quote-aware CSV parser — several fields (play descriptions) contain commas. */
function parseCSV(text) {
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else inQuotes = false
      } else field += c
    } else if (c === '"') inQuotes = true
    else if (c === ',') { row.push(field); field = '' }
    else if (c === '\n') { row.push(field); field = ''; rows.push(row); row = [] }
    else if (c === '\r') { /* skip */ }
    else field += c
  }
  if (field.length || row.length) { row.push(field); rows.push(row) }
  return rows
}

// A blank cell is missing, not zero: Number('') is 0, which read every
// timeout and end-of-quarter row (blank yard line) as a snap on the goal
// line and counted it as a red-zone trip.
const num = (v) => {
  if (v == null || v === '' || v === 'NA') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)
const round3 = (n) => (n == null ? null : Math.round(n * 1000) / 1000)
const round1 = (n) => (n == null ? null : Math.round(n * 10) / 10)
const round2 = (n) => (n == null ? null : Math.round(n * 100) / 100)

/** Explosive-play threshold — a standard "chunk play" definition, stated plainly so it's auditable. */
const isExplosive = (playType, yardsGained) =>
  (playType === 'run' && yardsGained >= 10) || (playType === 'pass' && yardsGained >= 20)

/**
 * One season's team efficiency table from the real play-by-play file.
 * Returns null if the file doesn't exist yet for this season.
 */
async function fetchSeason(season, ftn = null) {
  const url = seasonUrl(season)
  const res = await fetch(url)
  if (!res.ok) return null
  const gz = Buffer.from(await res.arrayBuffer())
  const text = gunzipSync(gz).toString('utf8')

  const rows = parseCSV(text)
  const header = rows[0]
  const col = Object.fromEntries(header.map((name, i) => [name, i]))
  const need = (name) => {
    if (!(name in col)) throw new Error(`${url} is missing expected column "${name}"`)
    return col[name]
  }
  const idx = {
    gameId: need('game_id'),
    homeTeam: need('home_team'),
    awayTeam: need('away_team'),
    seasonType: need('season_type'),
    posteam: need('posteam'),
    defteam: need('defteam'),
    playType: need('play_type'),
    yardsGained: need('yards_gained'),
    epa: need('epa'),
    success: need('success'),
    down: need('down'),
    firstDown: need('first_down'),
    interception: need('interception'),
    fumbleLost: need('fumble_lost'),
    rushAttempt: need('rush_attempt'),
    passAttempt: need('pass_attempt'),
    qbKneel: need('qb_kneel'),
    qbSpike: need('qb_spike'),
    yardline100: need('yardline_100'),
    fixedDrive: need('fixed_drive'),
    twoPointAttempt: need('two_point_attempt'),
    fixedDriveResult: need('fixed_drive_result'),
    week: need('week'),
    sack: need('sack'),
    passingYards: need('passing_yards'),
    rushingYards: need('rushing_yards'),
    qbDropback: need('qb_dropback'),
    totalHomeScore: need('total_home_score'),
    totalAwayScore: need('total_away_score'),
    posteamScore: need('posteam_score'),
    posteamScorePost: need('posteam_score_post'),
    fourthConverted: need('fourth_down_converted'),
    fourthFailed: need('fourth_down_failed'),
    driveTop: need('drive_time_of_possession'),
    // Tendencies (optional: a missing column only blanks that number).
    playId: col.play_id,
    pass: col.pass,
    wp: col.wp,
    halfSeconds: col.half_seconds_remaining,
    airYards: col.air_yards,
    passOe: col.pass_oe,
    shotgun: col.shotgun,
    noHuddle: col.no_huddle
  }
  const has = (k) => idx[k] != null

  // ---- The full team stat table (team-stats.json), from the same pass ----
  // Everything here is a plain count from the play-by-play, so it can be
  // checked against any official box score: yardage includes kneel-downs
  // and sack losses exactly as official team totals do; penalties are not
  // yardage. Per-game numbers divide by games actually played.
  const box = {}
  const forBox = (abbr) => (box[abbr] ??= {
    games: new Set(), points: 0, pointsAllowed: 0, maxWeek: 0,
    plays: 0, yards: 0, passYards: 0, rushYards: 0, dropbacks: 0,
    playsAllowed: 0, yardsAllowed: 0, passYardsAllowed: 0, rushYardsAllowed: 0, dropbacksFaced: 0,
    sacksMade: 0, sacksTaken: 0, takeaways: 0, giveaways: 0,
    fourthAtt: 0, fourthConv: 0, fourthAttAllowed: 0, fourthConvAllowed: 0,
    explosive: 0, explosiveAllowed: 0,
    drives: new Map(), driveTop: new Map(),
    redZoneTdsAllowed: new Set(),
    // Tendencies: offense (plays it ran) and defense (plays it faced).
    tPlays: 0, tPass: 0, tNeutral: 0, tNeutralPass: 0, tEarly: 0, tEarlyPass: 0,
    tOeSum: 0, tOeN: 0, tAtt: 0, tDeep: 0, tAirSum: 0, tAirN: 0, tShotgun: 0, tNoHuddle: 0,
    fPlays: 0, fDropbacks: 0, fPlayAction: 0, fRpo: 0, fScreen: 0, fMotion: 0,
    fDefDropbacks: 0, fBlitz: 0, fDefRuns: 0, fBoxSum: 0
  })
  const finals = new Map() // gameId -> { home, away, hs, as }
  const topSeconds = (v) => {
    const m = /^(\d+):(\d{2})$/.exec(v || '')
    return m ? Number(m[1]) * 60 + Number(m[2]) : null
  }

  const teams = {}
  const forTeam = (abbr) =>
    (teams[abbr] ??= {
      games: new Set(),
      offEpa: [], defEpa: [],
      offSuccess: [], defSuccess: [],
      offPlays: 0, offExplosive: 0,
      offThirdAtt: 0, offThirdConv: 0,
      defThirdAtt: 0, defThirdConv: 0,
      interceptions: 0, fumblesLost: 0,
      // Red zone is tracked per (game, drive) below, then rolled up.
      redZoneDrives: new Set(), redZoneTds: new Set(),
      // Opponent drives that reached inside this team's 20.
      redZoneTripsAllowed: new Set()
    })

  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]
    if (!r || r.length < header.length) continue
    if (r[idx.seasonType] !== 'REG') continue

    const gameId = r[idx.gameId]
    const home = normTeam(r[idx.homeTeam])
    const away = normTeam(r[idx.awayTeam])
    if (home) forTeam(home).games.add(gameId)
    if (away) forTeam(away).games.add(gameId)

    // Box-score accumulation (every scrimmage play, kneels and spikes
    // included, as official totals count them).
    {
      const hs = num(r[idx.totalHomeScore])
      const as = num(r[idx.totalAwayScore])
      if (gameId && hs != null && as != null) {
        const f = finals.get(gameId) ?? { home, away, hs: 0, as: 0, week: num(r[idx.week]) }
        f.hs = Math.max(f.hs, hs)
        f.as = Math.max(f.as, as)
        finals.set(gameId, f)
      }
      const pos = normTeam(r[idx.posteam])
      const def = normTeam(r[idx.defteam])
      const scrimmage = r[idx.rushAttempt] === '1' || r[idx.passAttempt] === '1'
      if (pos && def && scrimmage) {
        const o = forBox(pos)
        const d = forBox(def)
        const yards = num(r[idx.yardsGained]) ?? 0
        const isRush = r[idx.rushAttempt] === '1'
        o.plays++; d.playsAllowed++
        o.yards += yards; d.yardsAllowed += yards
        if (isRush) { o.rushYards += yards; d.rushYardsAllowed += yards } else { o.passYards += yards; d.passYardsAllowed += yards }
        if (r[idx.qbDropback] === '1') { o.dropbacks++; d.dropbacksFaced++ }
        if (r[idx.sack] === '1') { o.sacksTaken++; d.sacksMade++ }
        if (r[idx.interception] === '1' || r[idx.fumbleLost] === '1') { o.giveaways++; d.takeaways++ }
        if (isExplosive(r[idx.playType], yards)) { o.explosive++; d.explosiveAllowed++ }
        // Tendencies, on real plays only (no kneels or spikes).
        if (r[idx.qbKneel] !== '1' && r[idx.qbSpike] !== '1') {
          const dropback = has('pass') ? r[idx.pass] === '1' : r[idx.qbDropback] === '1'
          const down = r[idx.down]
          o.tPlays++
          if (dropback) o.tPass++
          if (down === '1' || down === '2') { o.tEarly++; if (dropback) o.tEarlyPass++ }
          const wp = has('wp') ? num(r[idx.wp]) : null
          const half = has('halfSeconds') ? num(r[idx.halfSeconds]) : null
          // Neutral: early down, game within 20–80% win probability, not
          // the last two minutes of a half — where play calls are choices,
          // not forced by the score or clock.
          if ((down === '1' || down === '2') && wp != null && wp >= 0.2 && wp <= 0.8 && half != null && half > 120) {
            o.tNeutral++
            if (dropback) o.tNeutralPass++
            const oe = has('passOe') ? num(r[idx.passOe]) : null
            if (oe != null) { o.tOeSum += oe; o.tOeN++ }
          }
          if (r[idx.passAttempt] === '1' && r[idx.sack] !== '1') {
            const air = has('airYards') ? num(r[idx.airYards]) : null
            if (air != null) { o.tAtt++; o.tAirSum += air; o.tAirN++; if (air >= 20) o.tDeep++ }
          }
          if (has('shotgun') && r[idx.shotgun] === '1') o.tShotgun++
          if (has('noHuddle') && r[idx.noHuddle] === '1') o.tNoHuddle++
          // FTN charting, joined by play.
          const f = ftn && has('playId') ? ftn.get(`${gameId}|${Number(r[idx.playId])}`) : null
          if (f) {
            o.fPlays++
            if (f.motion) o.fMotion++
            if (f.rpo) o.fRpo++
            if (dropback) {
              o.fDropbacks++; d.fDefDropbacks++
              if (f.playAction) o.fPlayAction++
              if (f.screen) o.fScreen++
              if (f.blitzers > 0) d.fBlitz++
            } else if (r[idx.rushAttempt] === '1' && f.box > 0) {
              d.fDefRuns++; d.fBoxSum += f.box
            }
          }
        }
      }
      if (pos && def && r[idx.down] === '4' && (r[idx.fourthConverted] === '1' || r[idx.fourthFailed] === '1')) {
        forBox(pos).fourthAtt++; forBox(def).fourthAttAllowed++
        if (r[idx.fourthConverted] === '1') { forBox(pos).fourthConv++; forBox(def).fourthConvAllowed++ }
      }
      // Drives: points scored by the offense on each of its drives, and
      // its time of possession (one value per drive).
      if (pos && gameId && r[idx.fixedDrive] && r[idx.playType] !== 'kickoff') {
        const key = `${gameId}:${r[idx.fixedDrive]}`
        const o = forBox(pos)
        const before = num(r[idx.posteamScore])
        const after = num(r[idx.posteamScorePost])
        const dr = o.drives.get(key) ?? { start: before, end: before }
        if (dr.start == null) dr.start = before
        if (after != null) dr.end = Math.max(dr.end ?? after, after)
        o.drives.set(key, dr)
        const t = topSeconds(r[idx.driveTop])
        if (t != null) o.driveTop.set(key, t)
        if (def && r[idx.fixedDriveResult] === 'Touchdown' && num(r[idx.yardline100]) != null && num(r[idx.yardline100]) <= 20 && !isTryPlay(r, idx)) {
          forBox(def).redZoneTdsAllowed.add(key)
        }
      }
    }

    const posteam = normTeam(r[idx.posteam])
    const defteam = normTeam(r[idx.defteam])
    const playType = r[idx.playType]
    const isRealPlay =
      (r[idx.rushAttempt] === '1' || r[idx.passAttempt] === '1') &&
      r[idx.qbKneel] !== '1' && r[idx.qbSpike] !== '1'

    // Red-zone tracking needs more than the "real" plays EPA counts (a
    // field goal snap inside the 20 still means the drive got there) — but
    // not the try after a touchdown: an extra point is snapped from the 15
    // and a two-point try from the 2, so counting them made every
    // touchdown drive a red-zone trip, long scores included. That inflated
    // both trips per game (3.3-6.6 a game, against a typical NFL team's
    // ~3) and the red-zone touchdown rate.
    const isTry = playType === 'extra_point' || r[idx.twoPointAttempt] === '1'
    if (posteam && gameId && !isTry) {
      const t = forTeam(posteam)
      const driveKey = `${gameId}:${r[idx.fixedDrive]}`
      const yardline = num(r[idx.yardline100])
      if (yardline != null && yardline <= 20) {
        t.redZoneDrives.add(driveKey)
        if (defteam) forTeam(defteam).redZoneTripsAllowed.add(driveKey)
      }
      if (r[idx.fixedDriveResult] === 'Touchdown') t.redZoneTds.add(driveKey)
    }

    if (!isRealPlay) continue

    const epa = num(r[idx.epa])
    const success = num(r[idx.success])
    const yardsGained = num(r[idx.yardsGained]) ?? 0
    const down = r[idx.down]
    const firstDown = r[idx.firstDown] === '1'

    if (posteam) {
      const t = forTeam(posteam)
      if (epa != null) t.offEpa.push(epa)
      if (success != null) t.offSuccess.push(success)
      t.offPlays += 1
      if (isExplosive(playType, yardsGained)) t.offExplosive += 1
      if (down === '3') { t.offThirdAtt += 1; if (firstDown) t.offThirdConv += 1 }
      if (r[idx.interception] === '1') t.interceptions += 1
      if (r[idx.fumbleLost] === '1') t.fumblesLost += 1
    }
    if (defteam) {
      const t = forTeam(defteam)
      if (epa != null) t.defEpa.push(epa)
      if (success != null) t.defSuccess.push(success)
      if (down === '3') { t.defThirdAtt += 1; if (firstDown) t.defThirdConv += 1 }
    }
  }

  const out = {}
  for (const [abbr, t] of Object.entries(teams)) {
    const games = t.games.size
    if (!games) continue
    out[abbr] = {
      games,
      epaPerPlayOff: round3(mean(t.offEpa)),
      epaPerPlayDef: round3(mean(t.defEpa)),
      successRateOff: round3(mean(t.offSuccess)),
      successRateDef: round3(mean(t.defSuccess)),
      explosivePlayRateOff: round3(t.offPlays ? t.offExplosive / t.offPlays : null),
      thirdDownRateOff: round3(t.offThirdAtt ? t.offThirdConv / t.offThirdAtt : null),
      thirdDownRateDef: round3(t.defThirdAtt ? t.defThirdConv / t.defThirdAtt : null),
      // Touchdown drives that never snapped inside the 20 (a long score)
      // are not red-zone trips, so only touchdowns on red-zone drives count.
      redZoneTdRateOff: round3(t.redZoneDrives.size
        ? [...t.redZoneDrives].filter((d) => t.redZoneTds.has(d)).length / t.redZoneDrives.size
        : null),
      redZoneTripsAllowedPerGame: round1(t.redZoneTripsAllowed.size / games),
      turnoverRate: round3(t.offPlays ? (t.interceptions + t.fumblesLost) / t.offPlays : null),
      playsPerGame: round1(t.offPlays / games)
    }
  }
  // ---- finish the stat table ----
  for (const [gameId, f] of finals) {
    for (const [team, pf, pa] of [[f.home, f.hs, f.as], [f.away, f.as, f.hs]]) {
      if (!team) continue
      const b = forBox(team)
      b.games.add(gameId)
      b.points += pf
      b.pointsAllowed += pa
      if (f.week > b.maxWeek) b.maxWeek = f.week
    }
  }
  const stats = {}
  for (const [abbr, b] of Object.entries(box)) {
    const g = b.games.size
    if (!g) continue
    const eff = teams[abbr]
    const drives = [...b.drives.values()]
    const drivePoints = drives.reduce((sum, d) => sum + Math.max(0, (d.end ?? 0) - (d.start ?? 0)), 0)
    const top = [...b.driveTop.values()].reduce((x, y) => x + y, 0)
    const rzAllowed = eff?.redZoneTripsAllowed.size ?? 0
    stats[abbr] = {
      games: g,
      throughWeek: b.maxWeek,
      offense: {
        pointsPerGame: round1(b.points / g),
        yardsPerGame: round1(b.yards / g),
        passYardsPerGame: round1(b.passYards / g),
        rushYardsPerGame: round1(b.rushYards / g),
        yardsPerPlay: round2(b.plays ? b.yards / b.plays : null),
        thirdDownPct: round3(eff?.offThirdAtt ? eff.offThirdConv / eff.offThirdAtt : null),
        fourthDownPct: round3(b.fourthAtt ? b.fourthConv / b.fourthAtt : null),
        fourthDownAttempts: b.fourthAtt,
        redZoneTdPct: round3(eff?.redZoneDrives.size ? [...eff.redZoneDrives].filter((d) => eff.redZoneTds.has(d)).length / eff.redZoneDrives.size : null),
        turnoversPerGame: round2(b.giveaways / g),
        timeOfPossession: g && top ? Math.round(top / g) : null,
        explosivePlaysPerGame: round1(b.explosive / g),
        epaPerPlay: round3(mean(eff?.offEpa ?? [])),
        epaPerGame: round1(eff ? eff.offEpa.reduce((x, y) => x + y, 0) / g : null),
        successRate: round3(mean(eff?.offSuccess ?? [])),
        pointsPerDrive: round2(drives.length ? drivePoints / drives.length : null),
        sacksTakenPerGame: round2(b.sacksTaken / g)
      },
      defense: {
        pointsAllowedPerGame: round1(b.pointsAllowed / g),
        yardsAllowedPerGame: round1(b.yardsAllowed / g),
        passYardsAllowedPerGame: round1(b.passYardsAllowed / g),
        rushYardsAllowedPerGame: round1(b.rushYardsAllowed / g),
        yardsPerPlayAllowed: round2(b.playsAllowed ? b.yardsAllowed / b.playsAllowed : null),
        sacksPerGame: round2(b.sacksMade / g),
        takeawaysPerGame: round2(b.takeaways / g),
        thirdDownPctAllowed: round3(eff?.defThirdAtt ? eff.defThirdConv / eff.defThirdAtt : null),
        fourthDownPctAllowed: round3(b.fourthAttAllowed ? b.fourthConvAllowed / b.fourthAttAllowed : null),
        redZoneTdPctAllowed: round3(rzAllowed ? b.redZoneTdsAllowed.size / rzAllowed : null),
        epaPerPlay: round3(mean(eff?.defEpa ?? [])),
        epaPerGame: round1(eff ? eff.defEpa.reduce((x, y) => x + y, 0) / g : null),
        successRate: round3(mean(eff?.defSuccess ?? [])),
        explosivePlaysAllowedPerGame: round1(b.explosiveAllowed / g),
        dropbacksFacedPerGame: round1(b.dropbacksFaced / g)
      },
      tendencies: {
        dropbackRate: round3(b.tPlays ? b.tPass / b.tPlays : null),
        neutralDropbackRate: round3(b.tNeutral ? b.tNeutralPass / b.tNeutral : null),
        earlyDownDropbackRate: round3(b.tEarly ? b.tEarlyPass / b.tEarly : null),
        passRateOverExpected: b.tOeN ? Math.round((b.tOeSum / b.tOeN) * 10) / 10 : null,
        deepPassRate: round3(b.tAtt ? b.tDeep / b.tAtt : null),
        airYardsPerAttempt: round1(b.tAirN ? b.tAirSum / b.tAirN : null),
        shotgunRate: round3(b.tPlays ? b.tShotgun / b.tPlays : null),
        noHuddleRate: round3(b.tPlays ? b.tNoHuddle / b.tPlays : null),
        playsPerGame: round1(b.tPlays / g),
        playActionRate: round3(b.fDropbacks >= 50 ? b.fPlayAction / b.fDropbacks : null),
        screenRate: round3(b.fDropbacks >= 50 ? b.fScreen / b.fDropbacks : null),
        rpoRate: round3(b.fPlays >= 100 ? b.fRpo / b.fPlays : null),
        motionRate: round3(b.fPlays >= 100 ? b.fMotion / b.fPlays : null),
        blitzRate: round3(b.fDefDropbacks >= 50 ? b.fBlitz / b.fDefDropbacks : null),
        boxDefendersVsRun: round2(b.fDefRuns >= 50 ? b.fBoxSum / b.fDefRuns : null),
        chartedShare: round3(b.tPlays ? b.fPlays / b.tPlays : null)
      }
    }
  }
  return Object.keys(out).length ? { efficiency: out, stats } : null
}

const isTryPlay = (r, idx) => r[idx.playType] === 'extra_point' || r[idx.twoPointAttempt] === '1'

/**
 * QB pressures by each defense, from Pro Football Reference's charting
 * (nflverse pfr_advstats). PFR credits pressures to individual defenders,
 * so a team's total can count one play twice when two rushers got there;
 * the rate is labelled "pressures per dropback", not "pressured dropbacks".
 */
/**
 * FTN's charting of every play (nflverse ftn_charting): play action, RPO,
 * screen, motion, blitzers and box count, keyed by game and play so it
 * joins to the play-by-play. null when the season isn't published.
 */
async function fetchFtn(season) {
  const url = `https://github.com/nflverse/nflverse-data/releases/download/ftn_charting/ftn_charting_${season}.csv`
  const res = await fetch(url)
  if (!res.ok) return null
  const rows = parseCSV(await res.text())
  const header = rows[0] ?? []
  const col = Object.fromEntries(header.map((n, i) => [n, i]))
  for (const c of ['nflverse_game_id', 'nflverse_play_id', 'is_play_action', 'is_screen_pass', 'is_rpo', 'is_motion', 'n_blitzers', 'n_defense_box']) {
    if (!(c in col)) throw new Error(`${url} is missing expected column "${c}"`)
  }
  const t = (v) => v === 'TRUE' || v === 'true' || v === '1'
  const out = new Map()
  for (const r of rows.slice(1)) {
    if (r.length < header.length) continue
    out.set(`${r[col.nflverse_game_id]}|${Number(r[col.nflverse_play_id])}`, {
      playAction: t(r[col.is_play_action]),
      screen: t(r[col.is_screen_pass]),
      rpo: t(r[col.is_rpo]),
      motion: t(r[col.is_motion]),
      blitzers: num(r[col.n_blitzers]) ?? 0,
      box: num(r[col.n_defense_box]) ?? 0
    })
  }
  return out.size ? out : null
}

async function fetchPressures(season) {
  const url = `https://github.com/nflverse/nflverse-data/releases/download/pfr_advstats/advstats_week_def_${season}.csv`
  const res = await fetch(url)
  if (!res.ok) return null
  const rows = parseCSV(await res.text())
  const header = rows[0] ?? []
  const col = Object.fromEntries(header.map((n, i) => [n, i]))
  for (const c of ['team', 'game_type', 'def_pressures']) if (!(c in col)) throw new Error(`${url} is missing expected column "${c}"`)
  const out = {}
  for (const r of rows.slice(1)) {
    if (r.length < header.length || r[col.game_type] !== 'REG') continue
    const team = normTeam(r[col.team])
    out[team] = (out[team] ?? 0) + (num(r[col.def_pressures]) ?? 0)
  }
  return out
}

async function main() {
  // Same latest-season discovery as fetch-player-stats.mjs: probe rather
  // than trust the wall clock, since nflverse's own publishing lag already
  // broke that assumption once for a different release this app uses.
  const clockYear = new Date().getFullYear()
  const candidates = [clockYear + 1, clockYear, clockYear - 1, clockYear - 2]

  let latestSeason = null
  let latestData = null
  for (const season of candidates) {
    console.log(`Checking ${seasonUrl(season)} ...`)
    const data = await fetchSeason(season, await fetchFtn(season).catch(() => null))
    if (data) { latestSeason = season; latestData = data; break }
  }
  if (latestSeason == null) {
    throw new Error(`No season found among candidates: ${candidates.join(', ')}`)
  }

  const priorSeason = latestSeason - 1
  console.log(`Checking ${seasonUrl(priorSeason)} ...`)
  const priorData = await fetchSeason(priorSeason, await fetchFtn(priorSeason).catch(() => null))

  const seasons = { [latestSeason]: latestData.efficiency }
  if (priorData) seasons[priorSeason] = priorData.efficiency

  // The full stat table, both seasons, kept apart and labelled.
  const statSeasons = {}
  for (const [season, data] of [[latestSeason, latestData], [priorSeason, priorData]]) {
    if (!data) continue
    const pressures = await fetchPressures(season).catch(() => null)
    for (const [abbr, t] of Object.entries(data.stats)) {
      const p = pressures?.[abbr]
      t.defense.pressuresPerDropback = p != null && t.defense.dropbacksFacedPerGame
        ? round3(p / (t.defense.dropbacksFacedPerGame * t.games))
        : null
    }
    statSeasons[season] = data.stats
  }
  writeFileSync(resolve(__dirname, '../src/data/generated/team-stats.json'), JSON.stringify({
    generatedAt: new Date().toISOString(),
    source: 'nflverse play-by-play (regular season); pressures from Pro Football Reference charting via nflverse pfr_advstats; play action, screens, RPOs, motion, blitzes and box counts from FTN Data charting via nflverse',
    definitions: {
      yards: 'Scrimmage yards from every pass and run play, kneel-downs and sack losses included, as official team totals count them; penalties are not yardage. Passing yards are net of sacks.',
      explosivePlays: 'Runs of 10+ yards and passes of 20+ yards.',
      pointsPerDrive: 'Points the offense scored on its own drives (touchdowns with the try, field goals), divided by its drives.',
      timeOfPossession: 'Seconds per game, summed from each drive\'s time of possession.',
      redZone: 'Drives with a snap inside the opponent 20 (tries after touchdowns excluded) that ended in a touchdown.',
      pressuresPerDropback: 'QB pressures credited to the defense by Pro Football Reference, per opponent dropback; one play can credit two defenders, so this is not the share of dropbacks pressured.',
      epa: 'Expected points added on scrimmage plays (kneels and spikes excluded), nflverse model.',
      neutral: 'Neutral situations: 1st and 2nd down, win probability between 20% and 80%, outside the last two minutes of each half.',
      passRateOverExpected: 'Neutral-situation dropback rate minus nflverse\'s expected dropback rate for the same down, distance, field position, score and clock, in percentage points.',
      ftn: 'Play action, screens, RPOs, motion, blitzes and box counts are FTN Data\'s charting (nflverse ftn_charting); shown once a team has enough charted plays.'
    },
    latestSeason,
    seasons: statSeasons
  }) + '\n')
  console.log('Wrote team-stats.json')

  const payload = {
    generatedAt: new Date().toISOString(),
    source: 'https://github.com/nflverse/nflverse-data (pbp release, regular season)',
    definitions: {
      explosivePlayRateOff: 'share of offensive plays gaining >=10 yards on a run or >=20 on a pass',
      redZoneTdRateOff: 'share of drives that reached inside the opponent 20 ending in a touchdown',
      redZoneTripsAllowedPerGame: 'opponent drives per game with at least one snap inside this team\'s 20',
      thirdDownRateOff: 'share of 3rd-down plays converted to a first down or touchdown'
    },
    latestSeason,
    seasons
  }

  const outDir = resolve(__dirname, '../src/data/generated')
  mkdirSync(outDir, { recursive: true })
  const out = resolve(outDir, 'team-efficiency.json')
  writeFileSync(out, JSON.stringify(payload, null, 2) + '\n')

  console.log(`Wrote ${out}`)
  console.log(`Latest season: ${latestSeason} (${Object.keys(latestData.efficiency).length} teams)`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
