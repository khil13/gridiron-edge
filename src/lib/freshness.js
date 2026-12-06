/**
 * freshness.js — how old each real, bundled data source actually is right
 * now, not just that it exists.
 *
 * Every generated file already carries its own real `generatedAt` from the
 * script that fetched it, but nothing in the app ever read it back out —
 * so a visitor had no way to tell a snapshot refreshed an hour ago from
 * one quietly stuck for a month (exactly the kind of silent failure a
 * scheduled GitHub Action can have without anyone noticing: a changed
 * nflverse file shape, a lapsed token, a renamed release). Each source
 * gets its own threshold from its own real refresh schedule (see each
 * source's fetch script/workflow) rather than one blanket number, because
 * a quiet injury report for a week means something different than a quiet
 * Next Gen Stats file, which nflverse itself only republishes on a slow,
 * season-behind cadence by design.
 */

import ratingsFile from '../data/generated/ratings.json'
import playerStatsMeta from '../data/generated/player-stats-meta.json'
import teamEfficiencyFile from '../data/generated/team-efficiency.json'
import playerNgsFile from '../data/generated/player-ngs.json'
import injuryReportFile from '../data/generated/injury-report.json'
import propAccuracyFile from '../data/generated/prop-accuracy.json'
import postedLinesFile from '../data/generated/posted-lines.json'
import lineHistoryFile from '../data/generated/line-history.json'
import forecastsFile from '../data/generated/game-forecasts.json'
import windAlertsFile from '../data/generated/wind-alerts.json'
import divisionModelFile from '../data/generated/division-model.json'
import gameModelFile from '../data/generated/game-model.json'
import teamStatsFile from '../data/generated/team-stats.json'
import predictionLedgerMeta from '../data/generated/prediction-ledger-meta.json'
import playerIndexFile from '../data/generated/players/index.json'
import firstHalfFile from '../data/generated/first-half.json'
import depthChartsFile from '../data/generated/depth-charts.json'
import parlayCorrelationFile from '../data/generated/parlay-correlation.json'

function entry(label, file, { expectedDays, note, extra, now = Date.now() } = {}) {
  const generatedAt = file?.generatedAt ?? null
  const ageDays = generatedAt ? (now - new Date(generatedAt).getTime()) / 86400000 : null
  const level =
    ageDays == null ? 'unknown'
      : expectedDays == null ? 'ok'
        : ageDays <= expectedDays ? 'ok'
          : ageDays <= expectedDays * 2 ? 'aging'
            : 'stale'
  return { label, generatedAt, ageDays, level, note: note ?? null, extra: extra ?? null, source: file?.source ?? null }
}

/** One row per real data source this app ships with. */
export function dataSources(now = Date.now()) {
  const withLine = (postedLinesFile.games ?? []).filter((g) => g.spread != null).length
  const historyGames = Object.keys(lineHistoryFile.games ?? {}).length
  const s = windAlertsFile.summary ?? {}
  return [
    // Daily job (update-division-history.yml). Posted lines and the line
    // history only rewrite when a line moves, which in season is daily.
    entry('Posted lines and line history', postedLinesFile, {
      expectedDays: 2,
      now,
      extra: `${withLine} games with a line · ${historyGames} tracked`
    }),
    entry('Kickoff forecasts', forecastsFile, {
      expectedDays: 1.5, // rewritten every daily run
      now,
      extra: `${(forecastsFile.games ?? []).length} open-air games`
    }),
    entry('Wind alert record', windAlertsFile, {
      expectedDays: 1.5,
      now,
      extra: `${s.graded ?? 0} graded · ${s.pending ?? 0} pending`
    }),
    entry('Model record (prediction ledger)', predictionLedgerMeta, {
      expectedDays: 2, // daily; rewrites whenever a pick is recorded or graded
      now,
      extra: `${predictionLedgerMeta.games ?? 0} games on record`
    }),
    entry('Divisional history', divisionModelFile, {
      expectedDays: 8, // rewrites when a division game finishes
      now,
      extra: divisionModelFile.throughDate ? `through ${divisionModelFile.throughDate}` : null
    }),
    entry('Game model, QB ratings, track record', gameModelFile, {
      expectedDays: 8, // refit in the Tue/Fri player-stats run; rewrites when results change
      now,
      extra: gameModelFile.throughDate ? `through ${gameModelFile.throughDate}` : null
    }),
    entry('Power ratings (season opener)', ratingsFile, {
      note: 'Rebuilt once per offseason from the prior season’s final record — not expected to move in-season.'
    }),
    entry('Player season stats', playerStatsMeta, {
      now,
      expectedDays: 4, // scheduled Tue/Fri
      extra: playerStatsMeta.latestSeason ? `${playerStatsMeta.latestSeason} season` : null
    }),
    entry('Team efficiency (EPA, success rate)', teamEfficiencyFile, {
      now,
      expectedDays: 4, // scheduled Tue/Fri
      extra: teamEfficiencyFile.latestSeason ? `${teamEfficiencyFile.latestSeason} season` : null
    }),
    // Written by the same run as player season stats, at the same moment —
    // read from the small meta file rather than pulling the whole defense
    // table into the main bundle just for its timestamp.
    entry('Player database', playerIndexFile, {
      now,
      expectedDays: 4, // same Tue/Fri run as player season stats
      extra: `${(playerIndexFile.players ?? []).length} players · ${playerIndexFile.priorSeason}–${playerIndexFile.season}`
    }),
    entry('Team statistics (offense and defense)', teamStatsFile, {
      now,
      expectedDays: 4, // same Tue/Fri run as team efficiency
      extra: teamStatsFile.latestSeason ? `${teamStatsFile.latestSeason} season` : null
    }),
    entry('Depth charts and head coaches', depthChartsFile, {
      now,
      expectedDays: 2, // daily job; rewritten only when a chart changes
      extra: depthChartsFile.season ? `${depthChartsFile.season} season` : null
    }),
    entry('Same-game parlay links', parlayCorrelationFile, {
      now,
      expectedDays: 8, // daily job; changes only when a week of games is added
      extra: parlayCorrelationFile.games ? `${parlayCorrelationFile.games.toLocaleString()} games since ${parlayCorrelationFile.from}` : null
    }),
    entry('First-half fit', firstHalfFile, {
      now,
      expectedDays: 8, // rewritten only when a new week's halves change it
      extra: firstHalfFile.games ? `${firstHalfFile.games.toLocaleString()} games since ${firstHalfFile.seasons?.[0]}` : null
    }),
    entry('Team defense allowed', playerStatsMeta, {
      now,
      expectedDays: 4,
      extra: playerStatsMeta.latestSeason ? `${playerStatsMeta.latestSeason} season` : null
    }),
    entry('Next Gen Stats', playerNgsFile, {
      expectedDays: 14, // nflverse's own slower publishing schedule, not this app's
      extra: playerNgsFile.latestSeason ? `${playerNgsFile.latestSeason} season` : null,
      note: 'Published on nflverse’s own slower schedule — often a season behind even when this snapshot is fresh.'
    }),
    entry('Injury report', injuryReportFile, {
      now,
      expectedDays: 3, // scheduled Wed/Thu/Fri/Sun
      extra: injuryReportFile.week ? `week ${injuryReportFile.week}` : null
    }),
    entry('Projection track record', propAccuracyFile, {
      now,
      expectedDays: 4, // graded in the same Tue/Fri run as player season stats
      extra: propAccuracyFile.throughWeek ? `through week ${propAccuracyFile.throughWeek}` : null
    })
  ]
}

/**
 * Whether games are being played: anything on the slate kicking off within
 * the last three or next ten days that is not preseason. Outside that the
 * scheduled jobs have nothing new to fetch, and a quiet file is expected.
 */
export function inSeason(games, now = Date.now()) {
  return (games ?? []).some((g) => !g.preseason && g.kickoff &&
    new Date(g.kickoff).getTime() > now - 3 * 86400000 && new Date(g.kickoff).getTime() < now + 10 * 86400000)
}

/** Sources past twice their expected refresh, for the app-wide warning — only in season. */
export function staleSources(games, now = Date.now()) {
  if (!inSeason(games, now)) return []
  return dataSources(now).filter((r) => r.level === 'stale')
}
