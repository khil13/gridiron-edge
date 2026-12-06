/**
 * log-predictions.mjs — record the model's picks before kickoff, and grade
 * them after.
 *
 * Each run, for every regular-season or playoff game in the next eight
 * days that has a posted line, this reproduces the app's own projection
 * with the app's own code and data:
 *
 *   ratings      opening ratings.json with this season's finished games
 *                replayed onto them (ratings.js applyResults — the same
 *                replay the app runs on ESPN's results; nflverse's scores
 *                for the same games are used here)
 *   projection   projectGame, then the quarterback adjustment (injury
 *                report + nflverse projected starters, sized by qbValue),
 *                the divisional adjustment and the roof/wind adjustment
 *                (game-forecasts.json) — exactly the app's order
 *   confidence   confidence.js, from the EPA model's agreement and the
 *                simulation, as the app computes it
 *
 * and records the model's side of the moneyline, spread and total at the
 * posted line and price (predictionLedger.js). A game is refreshed each
 * run until kickoff — the last version before kickoff is the prediction —
 * and never changed afterwards except to grade it; git history keeps every
 * version with its time. Games that kicked off before this ran are not
 * recorded at all rather than recorded late.
 *
 * Model settings are the app's defaults (a visitor can tune their own copy
 * in the Model tab; the record is for the default model).
 *
 * Writes src/data/generated/prediction-ledger.json. Run daily.
 * Usage: npm run log-predictions
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { GAMES_URL, GAME_COLUMNS, fetchCSV, requireColumns, toGame, easternToUtc } from './lib/nflverse.mjs'
import { DEFAULT_SETTINGS, projectGame } from '../src/lib/model.js'
import { applyResults } from '../src/lib/ratings.js'
import { applyInjuryAdjustment } from '../src/lib/injuries.js'
import { applyDivisionalAdjustment } from '../src/lib/divisional.js'
import { applyWeatherAdjustment } from '../src/lib/weatherAdjust.js'
import { projectGameEpa, blendedSeasonEfficiency } from '../src/lib/epaModel.js'
import { combineProjections } from '../src/lib/modelAgreement.js'
import { simulateGame } from '../src/lib/simulation.js'
import { confidenceFor } from '../src/lib/confidence.js'
import { leanRecord } from '../src/lib/leanRecord.js'
import { gamePredictions, gradePick } from '../src/lib/predictionLedger.js'
import { pickCase } from '../src/lib/pickCase.js'
import { reportCoversSlate } from '../src/lib/injuries.js'
import { stadiumFor } from '../src/data/stadiums.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const GEN = resolve(__dirname, '../src/data/generated')
const LEDGER = resolve(GEN, 'prediction-ledger.json')
const HORIZON_DAYS = 8
const read = (f) => JSON.parse(readFileSync(resolve(GEN, f), 'utf8'))
const key = (g) => `${g.season}|${g.date}|${g.away}@${g.home}`
const round = (n, d = 2) => (n == null || !Number.isFinite(n) ? null : Math.round(n * 10 ** d) / 10 ** d)

async function main() {
  const settings = DEFAULT_SETTINGS
  const ratingsFile = read('ratings.json')
  const injuryReport = read('injury-report.json')
  const gameModel = read('game-model.json')
  const divisionModel = read('division-model.json')
  const teamEff = read('team-efficiency.json')
  const forecasts = read('game-forecasts.json')
  const lineHistory = existsSync(resolve(GEN, 'line-history.json')) ? read('line-history.json') : { games: {} }

  const rows = await fetchCSV(GAMES_URL)
  requireColumns(rows, GAME_COLUMNS, 'games.csv')
  const season = ratingsFile.season
  const games = rows.map(toGame).filter((g) => g.season === season)
    .map((g) => ({ ...g, kickoff: easternToUtc(g.date, g.kickoffTime) }))
  const now = Date.now()
  const nowIso = new Date(now).toISOString()

  const ledger = existsSync(LEDGER)
    ? JSON.parse(readFileSync(LEDGER, 'utf8'))
    : { season, entries: {} }
  if (ledger.season !== season) {
    // A new season starts a new file; last season's stays in git history.
    ledger.season = season
    ledger.entries = {}
  }

  // ---- Ratings exactly as the app builds them ----
  const finished = games.filter((g) => g.homeScore != null && g.awayScore != null)
  const replay = applyResults(
    ratingsFile.ratings,
    finished.map((g) => ({ id: key(g), home: g.home, away: g.away, homeScore: g.homeScore, awayScore: g.awayScore, kickoff: g.kickoff, status: 'final', preseason: false })),
    settings
  )
  const ratings = replay.ratings
  const efficiency = blendedSeasonEfficiency(teamEff.seasons, teamEff.latestSeason)

  // ---- Record (or refresh) every upcoming game with a line ----
  let recorded = 0
  for (const g of games) {
    if (g.homeScore != null) continue
    const t = new Date(g.kickoff).getTime()
    if (t <= now || t > now + HORIZON_DAYS * 86400e3) continue
    if (g.spread == null && g.total == null && (g.homeML == null || g.awayML == null)) continue
    const k = key(g)
    const prior = ledger.entries[k]
    if (prior?.final) continue

    const game = { id: k, home: g.home, away: g.away, neutral: g.neutral, kickoff: g.kickoff, preseason: false, postseason: g.postseason }
    const base = projectGame({ ...game, homeRestDays: g.homeRest ?? 7, awayRestDays: g.awayRest ?? 7 }, ratings, settings)
    if (!base) continue
    const fc = (forecasts.games ?? []).find((f) => f.home === g.home && f.away === g.away && Math.abs(new Date(f.kickoff) - t) < 2 * 86400e3)
    const stadium = g.neutral ? null : stadiumFor(g.home)
    const projection = applyWeatherAdjustment(
      game,
      applyDivisionalAdjustment(
        game,
        applyInjuryAdjustment(game, { ...base, homeRestDays: g.homeRest, awayRestDays: g.awayRest }, injuryReport, settings, {
          qbModel: gameModel, projectedStarters: { home: g.homeQb, away: g.awayQb }
        }),
        divisionModel,
        settings
      ),
      { roof: stadium?.roof ?? null, windMph: fc?.windMph ?? null },
      gameModel.fit?.weather
    )
    const epa = projectGameEpa(game, efficiency, settings)
    const agreement = combineProjections(projection, epa, settings)
    const simulation = simulateGame(projection)
    const confidence = confidenceFor({ game, epaProjection: epa, modelAgreement: agreement, simulation, ratings, qbOut: projection.qbOut })

    const line = {
      spread: g.spread, total: g.total, homeML: g.homeML, awayML: g.awayML,
      homeSpreadOdds: g.homeSpreadOdds, awaySpreadOdds: g.awaySpreadOdds, overOdds: g.overOdds, underOdds: g.underOdds
    }
    const picks = gamePredictions({
      game, projection, line, gameLevel: confidence.level,
      leanRecordFor: (market, edge) => leanRecord(market, edge, gameModel),
      settings
    })
    // The case for each pick and how it could fail (pickCase.js), frozen
    // with the pick so the record shows what was known before kickoff.
    const toHome = (sp) => (sp == null ? null : sp === 0 ? 0 : -sp)
    const opening = lineHistory.games?.[k]?.snapshots?.[0] ?? null
    const caseCtx = {
      game,
      projection,
      agreement,
      confidence,
      injuries: reportCoversSlate(injuryReport, { season: g.season, week: g.week, seasonType: g.postseason ? 3 : 2 }) ? injuryReport.teams ?? {} : null,
      forecast: fc ?? null,
      daysToKickoff: (t - now) / 86400e3,
      lineMove: opening ? { openSpreadHome: toHome(opening.spread), spreadHome: toHome(g.spread), openTotal: opening.total ?? null, total: g.total } : null,
      recordFor: (market, edge) => leanRecord(market, edge, gameModel)
    }
    for (const p of picks) {
      const c = pickCase(p, caseCtx)
      p.evidence = c.evidence
      p.risks = c.risks
    }
    const qb = ['home', 'away'].filter((s) => projection.qbOut?.[s]).map((s) => {
      const c = projection.qbOut[s]
      return { team: g[s], out: c.name, backup: c.backup ?? null, points: c.points, reason: c.reason }
    })
    const body = {
      season: g.season,
      week: g.week,
      postseason: g.postseason,
      date: g.date,
      kickoff: g.kickoff,
      home: g.home,
      away: g.away,
      projection: {
        homePoints: round(projection.homeTeamTotal, 1),
        awayPoints: round(projection.awayTeamTotal, 1),
        margin: round(projection.margin, 2),
        total: round(projection.total, 1),
        homeWinProb: round(projection.homeWinProb, 3)
      },
      adjustments: {
        qb,
        divisional: projection.divisional ? { margin: projection.divisional.marginShift, total: projection.divisional.totalShift } : null,
        weather: projection.weather ? { total: projection.weather.totalShift, windMph: fc?.windMph ?? null } : null
      },
      confidence: confidence.level,
      confidenceFactors: confidence.factors,
      line,
      picks
    }
    // Bookkeeping fields are dropped, not nulled, before comparing: nulling
    // kept them in different key orders on each side, so the strings never
    // matched and every run logged a new version of every game.
    const content = ({ loggedAt, firstLoggedAt, versions, ...rest }) => JSON.stringify(rest)
    const unchanged = prior && content(prior) === content(body)
    if (unchanged) continue
    ledger.entries[k] = { ...body, firstLoggedAt: prior?.firstLoggedAt ?? nowIso, loggedAt: nowIso, versions: (prior?.versions ?? 0) + 1 }
    recorded++
  }

  // ---- Grade every recorded game that has finished ----
  let graded = 0
  const byKey = new Map(finished.map((g) => [key(g), g]))
  for (const [k, e] of Object.entries(ledger.entries)) {
    if (e.final) continue
    const g = byKey.get(k)
    if (!g) continue
    const final = {
      homeScore: g.homeScore,
      awayScore: g.awayScore,
      // nflverse's line for a finished game is its closing line.
      closing: { spread: g.spread, total: g.total, homeML: g.homeML, awayML: g.awayML }
    }
    e.picks = e.picks.map((p) => ({ ...p, ...gradePick(p, final, e) }))
    e.final = final
    e.gradedAt = nowIso
    graded++
  }

  if (!recorded && !graded && existsSync(LEDGER)) {
    console.log('prediction-ledger.json: nothing new to record or grade')
    return
  }
  ledger.generatedAt = nowIso
  ledger.source = 'The app\'s own model (default settings), reproduced from nflverse data; lines and closing lines from nflverse/nfldata games.csv'
  ledger.method = 'Recorded before kickoff by a scheduled job; the last version before kickoff is the prediction; graded at the recorded line and price, 1-unit stakes; closing-line value against nflverse\'s closing line.'
  ledger.ratingsThrough = replay.lastGame?.kickoff ?? null
  writeFileSync(LEDGER, JSON.stringify(ledger) + '\n')
  // A few bytes the app can read on every page (data freshness) without
  // pulling the whole record into the main bundle.
  writeFileSync(resolve(GEN, 'prediction-ledger-meta.json'), JSON.stringify({
    generatedAt: nowIso,
    season: ledger.season,
    games: Object.keys(ledger.entries).length,
    graded: Object.values(ledger.entries).filter((e) => e.final).length
  }) + '\n')
  console.log(`Wrote ${LEDGER}: ${recorded} recorded or refreshed, ${graded} graded, ${Object.keys(ledger.entries).length} games on record`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
