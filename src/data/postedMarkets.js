/**
 * postedMarkets.js — real sportsbook lines from nflverse, in the same
 * market shape the Odds API provider produces.
 *
 * Used whenever no Odds API key is set, in place of simulated prices.
 * scripts/fetch-posted-lines.mjs refreshes the file daily from nflverse's
 * schedule data, which carries each upcoming game's spread, total,
 * moneylines and the prices on both sides once books post them (usually
 * about a week ahead). It is one consensus line, not every book, and it is
 * as fresh as the last daily refresh, not live.
 *
 * Nothing is filled in: a side with no posted price is left null (the
 * edge code skips it), and a game with no posted line gets no market at
 * all rather than a made-up one.
 */

import POSTED from './generated/posted-lines.json'
import HISTORY from './generated/line-history.json'

const DAY = 86400e3

/** The posted row for one game: same teams, within four days of kickoff. */
export function findPosted(game, file = POSTED) {
  if (!game?.home || !game?.away) return null
  return (file?.games ?? []).find((g) => g.home === game.home && g.away === game.away &&
    (!game.kickoff || !g.date || Math.abs(new Date(game.kickoff) - new Date(`${g.date}T12:00:00Z`)) < 4 * DAY)) ?? null
}

/** The daily snapshots of one game's posted line (line-history.json), oldest first. */
export function findHistory(game, history = HISTORY) {
  if (!game?.home || !game?.away) return []
  const entry = Object.values(history?.games ?? {}).find((e) => e.home === game.home && e.away === game.away &&
    (!game.kickoff || Math.abs(new Date(game.kickoff) - new Date(`${e.date}T12:00:00Z`)) < 4 * DAY))
  return entry?.snapshots ?? []
}

/**
 * One game's market from its posted row. Spread is in nflverse's
 * convention (points the home team is favoured by); the market stores the
 * home team's spread as books post it (negative when favoured).
 */
export function postedMarket(game, row, postedAt = null, snapshots = []) {
  if (row?.spread == null) return null
  const spreadHome = row.spread === 0 ? 0 : -row.spread
  const toHome = (s) => (s === 0 ? 0 : -s)
  const moves = snapshots.filter((s) => s.spread != null)
  const book = {
    key: 'nflverse',
    name: 'Posted line (nflverse)',
    sharp: false,
    spread: {
      home: { line: spreadHome, price: row.homeSpreadOdds ?? null },
      away: { line: -spreadHome, price: row.awaySpreadOdds ?? null }
    },
    total: row.total != null ? { line: row.total, over: row.overOdds ?? null, under: row.underOdds ?? null } : null,
    moneyline: { home: row.homeML ?? null, away: row.awayML ?? null }
  }
  return {
    gameId: game.id,
    consensus: { spreadHome, total: row.total ?? null },
    // Real movement, one point per day the posted line changed.
    open: { spreadHome: moves.length ? toHome(moves[0].spread) : spreadHome, total: moves[0]?.total ?? row.total ?? null },
    movement: moves.map((s, i) => ({ step: i, at: s.at, spreadHome: toHome(s.spread), total: s.total })),
    firstSeen: moves[0]?.at ?? postedAt,
    books: [book],
    simulated: false,
    source: 'nflverse',
    postedAt,
    projectedStarters: { home: row.homeQb ?? null, away: row.awayQb ?? null }
  }
}

/** Markets for every game on the slate that has a posted line. */
export function postedMarkets(games, file = POSTED, history = HISTORY) {
  const markets = {}
  let matched = 0
  for (const game of games ?? []) {
    const m = postedMarket(game, findPosted(game, file), file?.generatedAt ?? null, findHistory(game, history))
    if (m) { markets[game.id] = m; matched++ }
  }
  return { markets, matched, unmatched: (games?.length ?? 0) - matched, asOf: file?.generatedAt ?? null }
}
