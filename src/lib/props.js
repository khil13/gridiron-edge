/**
 * props.js — anytime touchdown and quarterback passing-touchdown props.
 *
 * These are the hardest markets in the app to model and the easiest to lose
 * money on, so the maths is written to be conservative and the uncertainty
 * is surfaced rather than buried.
 *
 * The chain:
 *   1. The game model already projects each team's points.
 *   2. Points convert to an expected number of touchdowns.
 *   3. A player's share of his team's touchdowns comes from real season
 *      data, shrunk hard toward a positional prior while the sample is thin.
 *   4. Touchdowns per player are Poisson, so P(scores at least one) is
 *      1 - e^-lambda.
 *
 * Every step after the first depends on data that may be missing, stale, or
 * about to be invalidated by an inactive list. Nothing here is invented when
 * the data is absent — the player is omitted instead.
 */

import { expectedValue, impliedProb, devig } from './odds.js'
import { allowedYardsRatio } from './teamDefense.js'

/**
 * Points to touchdowns.
 *
 * An average NFL team scores about 22 points from roughly 2.3 touchdowns
 * plus field goals and extra points. The ratio is not points/7, because a
 * meaningful share of scoring comes from kicks.
 */
export const TOUCHDOWN_RATE = 0.105

export const expectedTouchdowns = (teamPoints) =>
  Math.max(0, (teamPoints ?? 0) * TOUCHDOWN_RATE)

/** Roughly 60% of NFL touchdowns are thrown rather than run. */
export const PASSING_TD_SHARE = 0.6

/**
 * Prior share of a team's touchdowns by role, used before real data exists
 * and blended with it afterwards. These are rough league-wide averages, not
 * team-specific, which is exactly why they get replaced as games are played.
 */
export const ROLE_PRIORS = {
  QB: 0.06,   // rushing only; passing touchdowns are handled separately
  RB1: 0.20, RB2: 0.08, RB: 0.05,
  WR1: 0.16, WR2: 0.11, WR3: 0.06, WR: 0.03,
  TE1: 0.09, TE: 0.03,
  K: 0, DEF: 0.02
}

/**
 * How much to trust a player's observed touchdown rate over the prior.
 *
 * Touchdowns are rare, so the rate is a very noisy statistic: one score in
 * two games is not a touchdown-every-other-week player. Weight on the
 * player's own rate is games / (games + 12) — a quarter at four games, half
 * at twelve.
 *
 * Both the constant and what it is applied to are measured, not assumed.
 * Walk-forward over every 2025 and 2026 player-week (project from only the
 * weeks before, compare to who actually scored), the previous version —
 * player touchdowns / team touchdowns, trusted by TEAM games at
 * games / (games + 6) — scored WORSE than ignoring the data and using the
 * positional prior alone (main-player Brier 0.1974 vs 0.1939 in 2025,
 * 0.1965 vs 0.1907 in 2026): it overreacted, so a player it called 55% to
 * score did so about 45% of the time, and one it called 6% scored 12-15%.
 * It also summed touchdowns across seasons — a player with nothing yet this
 * year carries last season's 17-game total (see playerData.js) — into the
 * same "team touchdowns" as teammates' three-game totals.
 *
 * Per-game rates from each player's own sample, trusted by that player's
 * own games at K=12, beat both the old version and prior-only in both
 * seasons (0.1928 and 0.1891), with the average calibration gap for main
 * players down from 5.0 / 4.5 points to 2.2 / 2.0.
 */
export const TD_SHRINKAGE_K = 12

export function sampleWeight(games) {
  if (!games || games <= 0) return 0
  return games / (games + TD_SHRINKAGE_K)
}

/**
 * Blend a player's observed share of his team's touchdown rate with the
 * positional prior.
 *
 * @param {number} playerRate   the player's touchdowns per game, own sample
 * @param {number} teamRate     the sum of that rate over the team's pool
 * @param {number} playerGames  games behind the player's own rate
 * @param {string} role         key into ROLE_PRIORS
 */
export function touchdownShare(playerRate, teamRate, playerGames, role) {
  const prior = ROLE_PRIORS[role] ?? 0.04
  if (!teamRate || !playerGames) return prior
  const observed = playerRate / teamRate
  const w = sampleWeight(playerGames)
  return observed * w + prior * (1 - w)
}

/** A player's touchdowns per game from his own sample, or 0 with none. */
export const touchdownRate = (p) => {
  const games = p?.stats?.games ?? 0
  return games > 0 ? (p.tds ?? 0) / games : 0
}

/* ---------- Poisson ---------- */

export const poissonAtLeastOne = (lambda) => 1 - Math.exp(-Math.max(0, lambda))

export function poissonPmf(k, lambda) {
  if (lambda <= 0) return k === 0 ? 1 : 0
  let logP = -lambda + k * Math.log(lambda)
  for (let i = 2; i <= k; i++) logP -= Math.log(i)
  return Math.exp(logP)
}

/** P(X > line) for a half-point line, i.e. P(X >= ceil(line)). */
export function poissonOver(lambda, line) {
  const need = Math.ceil(line)
  let below = 0
  for (let k = 0; k < need; k++) below += poissonPmf(k, lambda)
  return Math.max(0, Math.min(1, 1 - below))
}

/** Probability of landing exactly on a whole-number line, which pushes. */
export const poissonPush = (lambda, line) =>
  Number.isInteger(line) ? poissonPmf(line, lambda) : 0

/* ---------- Player projections ---------- */

/**
 * Whether a player cannot play this game: ruled Out on the injury report,
 * or on a reserve list (injured reserve, PUP, non-football injury), or
 * suspended. Questionable and Doubtful players might still suit up, so
 * they stay in. Shared by the touchdown pool (below), the volume table
 * (PropsTab.jsx) and the Matchup tab so an unavailable player is dropped
 * from all of them the same way.
 *
 * Injured reserve used to be left in on purpose (only an exact "Out"
 * matched), which put players who cannot play — Alec Pierce on IR, say —
 * into the projections with a real-looking line.
 */
const UNAVAILABLE = /^(out|injured reserve|ir|injured reserve - designated for return|reserve\/injured|physically unable to perform|pup|reserve\/pup|non-football injury|nfi|reserve\/nfi|suspended|reserve\/suspended)$/i
export const isRuledOut = (status) => UNAVAILABLE.test(String(status || '').trim())

/**
 * Project every listed player's anytime-touchdown probability.
 *
 * @param {Array}  players  [{ id, name, team, role, tds, stats: { games } }]
 * @param {object} teamCtx  { [abbr]: { expectedTds, teamTds, games } }
 */
export function projectAnytimeTouchdowns(players, teamCtx) {
  // Each team's touchdown rate as the sum of its own pool's per-game rates
  // — every player measured over his own games, so a three-game total and
  // a seventeen-game one are never added together as if they were alike.
  const teamRate = {}
  for (const p of players) teamRate[p.team] = (teamRate[p.team] ?? 0) + touchdownRate(p)

  return players
    .map((p) => {
      const ctx = teamCtx[p.team]
      if (!ctx || !ctx.expectedTds) return null

      const games = p.stats?.games ?? 0
      // A flat share means the caller could not establish a depth chart, so
      // there is nothing to blend an observed rate against.
      const share = p.flatShare != null
        ? p.flatShare
        : touchdownShare(touchdownRate(p), teamRate[p.team], games, p.role)
      const lambda = ctx.expectedTds * share
      return {
        ...p,
        share: round3(share),
        lambda: round3(lambda),
        prob: poissonAtLeastOne(lambda),
        // Carried through so the UI can say how much of this is a guess.
        sampleWeight: round2(sampleWeight(games)),
        teamGames: ctx.games ?? 0
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.prob - a.prob)
}

/**
 * Normalise the field so the projected touchdown scorers add up.
 *
 * Independent per-player probabilities do not have to be consistent with the
 * number of touchdowns the game model expects. Scaling the field to match is
 * what keeps the two halves of the model honest with each other.
 */
export function normaliseField(projections, teamCtx) {
  const byTeam = {}
  for (const p of projections) (byTeam[p.team] ??= []).push(p)

  const out = []
  for (const [team, players] of Object.entries(byTeam)) {
    const ctx = teamCtx[team]
    const target = ctx?.expectedTds ?? 0
    const sum = players.reduce((s, p) => s + p.lambda, 0)
    const scale = sum > 0 && target > 0 ? target / sum : 1
    for (const p of players) {
      const lambda = p.lambda * scale
      out.push({ ...p, lambda: round3(lambda), prob: poissonAtLeastOne(lambda) })
    }
  }
  return out.sort((a, b) => b.prob - a.prob)
}

/**
 * Quarterback passing touchdowns.
 *
 * The team's expected touchdowns, split to the passing share, then treated
 * as Poisson. A starter is assumed to take essentially all of a team's
 * passing touchdowns; a backup taking over mid-game is exactly the sort of
 * thing this model cannot see, which is why the UI says so.
 */
export function projectPassingTouchdowns(teamPoints, { passShare = PASSING_TD_SHARE, starterShare = 0.93 } = {}) {
  const lambda = expectedTouchdowns(teamPoints) * passShare * starterShare
  return {
    lambda: round3(lambda),
    /** @param {number} line e.g. 1.5 */
    over: (line) => {
      const push = poissonPush(lambda, line)
      const win = poissonOver(lambda, line)
      return { win, push, lose: Math.max(0, 1 - win - push) }
    },
    under: (line) => {
      const push = poissonPush(lambda, line)
      const over = poissonOver(lambda, line)
      return { win: Math.max(0, 1 - over - push), push, lose: over }
    }
  }
}

/* ---------- Removing the vig from a many-outcome market ---------- */

/**
 * Anytime touchdown is not a two-way market.
 *
 * A book posts a list of "yes" prices whose implied probabilities sum well
 * above the number of players who will actually score — holds of ten to
 * twenty percent are normal here, several times what a spread carries.
 * Treating each price as a fair two-way market would manufacture an edge on
 * almost every player.
 *
 * Two things make this easy to get wrong, and both are guarded:
 *
 *   1. The posted field covers BOTH teams, but players compete for their own
 *      team's touchdowns. Normalising a whole-game field against one team's
 *      expected scorers halves every probability. So the field is split by
 *      team and each side normalised against its own expectation.
 *
 *   2. It only works on a COMPLETE field. Devigging a subset scales the
 *      survivors up to cover the missing players and invents an edge on
 *      every one of them.
 *
 * @param {Array<{team:string, impliedProb:number}>} entries whole posted field
 * @param {object} teamCtx { [abbr]: { expectedTds } }
 * @param {number} minField smallest per-team list treated as complete
 */
export function devigField(entries, teamCtx, { minField = 6 } = {}) {
  const byTeam = {}
  for (const e of entries) (byTeam[e.team] ??= []).push(e)

  const out = new Map()
  const teams = {}

  for (const [team, list] of Object.entries(byTeam)) {
    const target = expectedScorers(teamCtx[team]?.expectedTds ?? 0)
    const sum = list.reduce((s, e) => s + e.impliedProb, 0)
    const scale = sum > 0 && target > 0 ? target / sum : 1

    // A scale above 1 means the prices imply FEWER scorers than the game is
    // expected to produce, which does not happen in a real market: a book
    // always sells more probability than exists. Together with a short list
    // it means the field is incomplete, so it is left alone and flagged.
    const complete = list.length >= minField && scale <= 1 && target > 0

    teams[team] = {
      players: list.length,
      impliedSum: round3(sum),
      expectedScorers: round3(target),
      hold: complete ? round3(sum / target - 1) : null,
      complete
    }

    for (const e of list) {
      out.set(e, complete ? Math.min(0.99, e.impliedProb * scale) : e.impliedProb)
    }
  }

  return {
    fair: entries.map((e) => out.get(e)),
    teams,
    complete: Object.values(teams).every((t) => t.complete)
  }
}

/**
 * Distinct scorers expected, given a number of touchdowns.
 *
 * Fewer than the touchdown count, because one player scoring twice is common.
 * From a Poisson field spread over roughly n contributors, the expected
 * number of distinct scorers is n(1 - e^(-tds/n)).
 */
export function expectedScorers(totalTds, contributors = 6.5) {
  if (totalTds <= 0) return 0
  return contributors * (1 - Math.exp(-totalTds / contributors))
}

/** A team's total tracked touchdowns and games played, from its own roster. */
export function teamGameData(players, team) {
  const teamPlayers = players.filter((p) => p.team === team)
  const teamTds = teamPlayers.reduce((s, p) => s + (p.tds ?? 0), 0)
  const games = teamPlayers.reduce((m, p) => Math.max(m, p.stats?.games ?? 0), 0)
  return { teamTds, games }
}

/**
 * A player's name reduced to a matching key: lower case, letters only, and
 * no generational suffix. ESPN and nflverse disagree about suffixes from
 * player to player — ESPN's "Travis Etienne Jr." is nflverse's "Travis
 * Etienne", while nflverse keeps "Kenneth Walker III" — and a mismatch
 * silently cost a player every stat this app has on him.
 */
export const normPropName = (n) =>
  String(n || '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\s+/g, ' ').trim()
    .replace(/ (jr|sr|ii|iii|iv|v)$/, '')

/**
 * The full anytime-touchdown market for one game: the model's projection for
 * every rostered player, matched against the best posted price per player and
 * devigged per team.
 *
 * Shared by the Props tab (one game, loaded on demand) and the Card of the
 * day (a whole slate, opt-in because of the API cost) so this maths lives in
 * exactly one place rather than drifting apart between the two callers.
 * Stake sizing is deliberately left to the caller — it needs settings
 * (bankroll, Kelly fraction) this module has no business knowing about.
 */
export function analyseAnytimeTouchdowns({ game, proj, rosters, props }) {
  // teamTds/games are season history — a ruled-out player's real games
  // played while healthy still belong in that total, so these are computed
  // from the full roster, not the pool he's about to be dropped from below.
  const homeGames = teamGameData(rosters.players, game.home)
  const awayGames = teamGameData(rosters.players, game.away)
  const teamCtx = {
    [game.home]: { expectedTds: expectedTouchdowns(proj.homeTeamTotal), ...homeGames },
    [game.away]: { expectedTds: expectedTouchdowns(proj.awayTeamTotal), ...awayGames }
  }

  // A player ruled out cannot score. Dropping him from the pool before
  // projecting — rather than projecting him anyway and only flagging it in
  // the UI afterward — lets normaliseField's existing per-team rescale do
  // the honest thing: the teammates who are actually playing pick up his
  // vacated share of the team's expected touchdowns, the same real
  // mechanism that already keeps the field summing to expectedTds.
  const available = rosters.players.filter((p) => !isRuledOut(p.injury))

  const projected = normaliseField(
    projectAnytimeTouchdowns(
      available.map((p) => ({ ...p, tds: p.tds ?? 0 })),
      teamCtx
    ),
    teamCtx
  )
  const byName = new Map(projected.map((p) => [normPropName(p.name), p]))

  const bestByPlayer = new Map()
  for (const o of props?.anytime ?? []) {
    const key = normPropName(o.player)
    const current = bestByPlayer.get(key)
    if (!current || o.price > current.price) bestByPlayer.set(key, o)
  }

  const entries = [...bestByPlayer.entries()]
    .map(([key, o]) => {
      const model = byName.get(key)
      return model
        ? { key, ...o, team: model.team, model, impliedProb: impliedProb(o.price) }
        : null
    })
    .filter(Boolean)

  const dv = entries.length ? devigField(entries, teamCtx) : null

  const anytime = entries.map((e, i) => {
    const teamDevig = dv?.teams?.[e.team]
    const devigged = !!teamDevig?.complete
    const fair = devigged ? dv.fair[i] : null
    const ev = devigged ? expectedValue(e.model.prob, e.price) : null
    return {
      ...e,
      fair,
      ev,
      devigged,
      edge: devigged ? e.model.prob - fair : null
    }
  }).sort((a, b) => (b.ev ?? -Infinity) - (a.ev ?? -Infinity))

  return { anytime, projected, teamCtx, devig: dv, hasPrices: entries.length > 0 }
}


/* ------------------------------------------------------------------ */
/* Yardage, receptions and volume props                                */
/* ------------------------------------------------------------------ */

import { overProbabilityFor, cvFor } from './distributions.js'

/** Markets that can be projected from season rate data. */
export const VOLUME_MARKETS = [
  { key: 'receivingYards', label: 'Receiving yards', stat: 'receivingYards', positions: ['WR', 'TE', 'RB'] },
  { key: 'receptions', label: 'Receptions', stat: 'receptions', positions: ['WR', 'TE', 'RB'] },
  { key: 'rushingYards', label: 'Rushing yards', stat: 'rushingYards', positions: ['RB', 'QB', 'WR'] },
  { key: 'rushingAttempts', label: 'Rush attempts', stat: 'rushingAttempts', positions: ['RB', 'QB'] },
  { key: 'passingYards', label: 'Passing yards', stat: 'passingYards', positions: ['QB'] }
]

/**
 * Positional-average per-game rates, used only when a player's own season
 * rate is unavailable (ESPN's per-athlete stats feed has been unreliable —
 * see playerData.js). Rough, public, well-known NFL per-game norms by
 * depth-chart role, not this player's own numbers.
 *
 * This is exactly the same tradeoff the touchdown model already makes —
 * blend toward a positional prior when real data is thin — extended to
 * volume markets, which the rest of this file used to refuse outright ("a
 * positional average is worthless for a yardage line"). That is still true
 * as a *substitute* for real data; it is better than refusing to show
 * anything at all, provided it is never presented as this player's own
 * rate. Every row built from this is flagged `synthetic: true` so the UI
 * can say so.
 */
export const VOLUME_PRIORS = {
  QB:  { passingYards: 235, passingAttempts: 33, rushingYards: 14, rushingAttempts: 3 },
  RB1: { rushingYards: 65, rushingAttempts: 14, receivingYards: 18, receptions: 2.5 },
  RB2: { rushingYards: 30, rushingAttempts: 7, receivingYards: 8, receptions: 1.2 },
  RB:  { rushingYards: 12, rushingAttempts: 3, receivingYards: 4, receptions: 0.6 },
  WR1: { receivingYards: 68, receptions: 5.2 },
  WR2: { receivingYards: 45, receptions: 3.8 },
  WR3: { receivingYards: 28, receptions: 2.5 },
  WR:  { receivingYards: 14, receptions: 1.3 },
  TE1: { receivingYards: 42, receptions: 3.6 },
  TE2: { receivingYards: 24, receptions: 2.2 },
  TE:  { receivingYards: 16, receptions: 1.5 }
}

/**
 * Project a player's volume statistic for one game.
 *
 * Three inputs, all real: the player's per-game rate this season, how this
 * game's environment compares with the games behind that rate, and — for
 * rushing and receiving yards, the only sides team-defense.json actually
 * covers — how this specific opponent's real defense has fared against
 * that side of the ball this season. A receiver facing a defense that
 * allows well above the league average on that side gets scaled up; one
 * facing a stingy defense gets scaled down. This is the real, bundled
 * version of "history vs the team they're playing" — the opponent's own
 * games, not this one player's (too thin a sample to mean anything most
 * weeks), and it is left off entirely rather than guessed at when the
 * opponent has no games on record yet.
 *
 * A fourth, optional input layers on top of those, for rushing markets
 * only: expected game script. Teams projected to lead run more to shorten
 * the game; teams projected to trail run less — a well-established, real
 * NFL pattern, not a measurement of these specific teams (this app has no
 * play-by-play with game state to measure it directly). Built from the
 * model's own projected margin, kept small, and clearly labelled as a
 * modelling assumption rather than presented as data. The mirror-image
 * boost to a trailing team's passing game was tried and removed: measured
 * against real results it added error (see ENVIRONMENT_DAMPING below).
 *
 * All three adjustments are deliberately damped. Game totals, a single
 * defense's season rate, and a projected margin all move more than any
 * individual's share of them, so passing any of these ratios through in
 * full would overstate every projection.
 *
 * How damped is measured rather than assumed. Walk-forward over 2025 and
 * 2026 main players, with each game's real pre-kickoff market total and
 * spread standing in for the projection (a better game read than this
 * model's own, so the best case for these adjustments):
 *
 *   - Environment at the previous 0.6 ADDED error in most markets —
 *     passing yards MAE 62.3 -> 63.1 (2025) and 61.0 -> 64.4 (2026), rush
 *     attempts 3.11 -> 3.17 and 3.23 -> 3.31. At 0.15 it is neutral to
 *     slightly helpful everywhere and never worse than leaving it off.
 *   - The opponent-defense factor at 0.4 is a small real gain on rushing
 *     yards in both seasons (17.39 -> 17.34, 17.05 -> 16.90) and a wash on
 *     receiving. Left as is.
 *   - Game script helps rushing a little in both seasons (17.39 -> 17.26,
 *     17.05 -> 16.99) but on the PASSING side it added error in both —
 *     passing yards 62.3 -> 63.6 and 61.0 -> 61.5 — because a team
 *     projected to trail is, on average, also the worse offense, which the
 *     player's own rate already reflects. It now applies to the rushing
 *     side only.
 */
export const ENVIRONMENT_DAMPING = 0.15
export const DEFENSE_DAMPING = 0.4
export const GAME_SCRIPT_MAX_SWING = 0.15
export const GAME_SCRIPT_MARGIN_CAP = 21 // a three-possession game; beyond this the script is already as lopsided as it gets

/**
 * How hard to pull a player's own observed per-game rate back toward the
 * positional prior while his sample is thin. Weight on his own rate is
 * games/(games+K) — at K=3 that's 25% at one game, 50% at three, 73% at
 * eight. Without this, one big (or quiet) game fully became next week's
 * projection: real early-2026 numbers showed receiving/rushing projections
 * built this way swinging 60-170 yards off a single prior game.
 *
 * Validated, not guessed: walk-forward against real 2026 weeks 2-4 (project
 * from only the weeks before each one, compare to that week's real result)
 * — unshrunk receiving-yards MAE was 19.9 (RMSE 30.7); shrinking toward the
 * real per-position rate at K=3 brought it to ~17.7 (RMSE ~26.5), and the
 * same held for rushing yards. K=2 scored marginally better still on both
 * markets in that same test, but one small walk-forward window isn't
 * grounds to fit the constant that tightly — K=3 sits inside the validated
 * range without chasing the single best value this exact sample happened
 * to prefer.
 */
export const VOLUME_SHRINKAGE_K = 3

/**
 * Receiving markets regress toward the player's OWN previous season, not
 * just his role's league average.
 *
 * "A WR1 averages 68 yards" is a weak statement about any particular WR1;
 * what he did over a full season last year is a much stronger one, and the
 * bundled snapshot already carries it. So where last season exists, the
 * prior becomes last season's own per-game rate (itself pulled toward the
 * role average by PRIOR_SEASON_K games' worth, since roles change), and —
 * being a better prior — it is held slightly longer (K=5 rather than 3).
 *
 * Validated the same walk-forward way, on both seasons: main-player
 * receiving-yards MAE 21.93 -> 21.48 (2025) and 24.03 -> 22.73 (2026), with
 * the bias toward over-projecting cut from +2.2 / +2.5 yards to +1.4 /
 * +0.6; receptions 1.69 -> 1.67 and 1.81 -> 1.73.
 *
 * Deliberately NOT applied to rushing or passing: the same test showed no
 * gain there (rushing yards 17.66 -> 17.74 and 17.47 -> 17.73) — backfield
 * roles turn over between seasons far more than a receiver's does — so
 * those keep the role prior alone.
 */
export const PLAYER_PRIOR_STATS = new Set(['receivingYards', 'receptions'])
export const PLAYER_PRIOR_K = 5
export const PRIOR_SEASON_K = 4

const DEFENSE_SIDE = { rushingYards: 'rushing', receivingYards: 'receiving' }
// Rushing side only — see the measurements above ENVIRONMENT_DAMPING.
const GAME_SCRIPT_SIDE = { rushingYards: 'rushing', rushingAttempts: 'rushing' }

const clampDefenseRatio = (r) => Math.max(0.8, Math.min(1.25, r))
const clampGameScriptRatio = (r) => Math.max(1 - GAME_SCRIPT_MAX_SWING, Math.min(1 + GAME_SCRIPT_MAX_SWING, r))

/**
 * -1 (big underdog) to +1 (big favorite), from this team's own projected
 * margin (positive = projected to win by that much). Capped at a
 * three-possession game — beyond that the script is already as lopsided as
 * this model treats it, rather than letting a 35-point projection claim an
 * even bigger effect than a 21-point one.
 */
const scriptRatio = (marginForTeam) =>
  Math.max(-1, Math.min(1, marginForTeam / GAME_SCRIPT_MARGIN_CAP))

export function projectVolume(player, market, { teamPoints, teamAverage, opponent, marginForTeam }) {
  const stats = player.stats
  const games = stats?.games
  const total = stats?.[market.stat]

  let perGame
  let synthetic
  let projectedRate
  let shrinkage = null
  if (games >= 1 && total != null) {
    perGame = total / games // the player's real, observed rate — shown as-is, never shrunk
    synthetic = false
    const rolePrior = VOLUME_PRIORS[player.role]?.[market.stat]
    let prior = rolePrior
    let k = VOLUME_SHRINKAGE_K
    let ownPrior = false
    // Last season's own rate, where this season is the sample being shrunk
    // (a player whose `stats` already ARE last season's has nothing earlier
    // bundled to regress toward).
    const last = player.priorStats
    if (PLAYER_PRIOR_STATS.has(market.stat) && !player.statsPriorSeason && last?.games > 0 && last[market.stat] != null) {
      const lastRate = last[market.stat] / last.games
      prior = rolePrior == null
        ? lastRate
        : (last.games * lastRate + PRIOR_SEASON_K * rolePrior) / (last.games + PRIOR_SEASON_K)
      k = PLAYER_PRIOR_K
      ownPrior = true
    }
    if (prior != null) {
      const w = games / (games + k)
      projectedRate = perGame * w + prior * (1 - w)
      shrinkage = { weight: round2(w), prior: round1(prior), ownPrior }
    } else {
      projectedRate = perGame
    }
  } else {
    // No real rate for this player. Fall back to a positional average
    // rather than refusing outright — clearly flagged as synthetic so nothing
    // downstream can present it as this player's own number.
    const prior = VOLUME_PRIORS[player.role]?.[market.stat]
    if (prior == null) return null
    perGame = prior
    projectedRate = prior
    synthetic = true
  }
  if (perGame <= 0 || projectedRate <= 0) return null

  const ratio = teamAverage > 0 ? teamPoints / teamAverage : 1
  const damped = 1 + (ratio - 1) * ENVIRONMENT_DAMPING

  const side = DEFENSE_SIDE[market.stat]
  const defense = side && opponent ? allowedYardsRatio(opponent, side) : null
  const defenseFactor = defense ? clampDefenseRatio(1 + (defense.ratio - 1) * DEFENSE_DAMPING) : 1

  const scriptSide = GAME_SCRIPT_SIDE[market.stat]
  const hasScript = scriptSide && Number.isFinite(marginForTeam)
  // Leading favors the run; trailing works against it.
  const scriptFactor = hasScript
    ? clampGameScriptRatio(1 + scriptRatio(marginForTeam) * GAME_SCRIPT_MAX_SWING)
    : 1

  const mean = projectedRate * clampRatio(damped) * defenseFactor * scriptFactor

  return {
    market: market.key,
    label: market.label,
    perGame: round1(perGame),
    games: games ?? 0,
    synthetic,
    shrinkage,
    environment: round2(damped),
    defense: defense
      ? { factor: round2(defenseFactor), rank: defense.rank, isPrior: defense.isPrior, season: defense.season, opponent }
      : null,
    gameScript: hasScript ? { factor: round2(scriptFactor), marginForTeam: round1(marginForTeam) } : null,
    mean: round1(mean),
    variability: cvFor(market.key, mean),
    /** @param {number} line */
    over: (line) => overProbabilityFor(market.key, mean, line),
    under: (line) => {
      const o = overProbabilityFor(market.key, mean, line)
      return o ? { win: o.lose, push: o.push, lose: o.win } : null
    }
  }
}

/** Keep the environment adjustment inside believable bounds. */
const clampRatio = (r) => Math.max(0.65, Math.min(1.45, r))

/**
 * Which markets a player can actually be projected for.
 *
 * Real season data wins when it exists. Otherwise a market is still offered
 * if a positional average exists for this role — synthetic, and flagged as
 * such by projectVolume, but a rough number beats none. A player whose role
 * carries no prior at all for a given stat (e.g. a WR's passing yards) still
 * gets nothing invented for it.
 */
export function availableMarkets(player) {
  const base = player.position === 'FB' ? 'RB' : player.position
  return VOLUME_MARKETS.filter((m) => {
    if (!m.positions.includes(base)) return false
    const hasReal = (player.stats?.[m.stat] ?? 0) > 0 && (player.stats?.games ?? 0) > 0
    const hasPrior = (VOLUME_PRIORS[player.role]?.[m.stat] ?? 0) > 0
    return hasReal || hasPrior
  })
}

/**
 * Real yardage/volume lines, priced against the model.
 *
 * Unlike anytime touchdown — where many players can score, so the whole
 * posted field has to be normalised together — an Over/Under yardage line
 * is a genuine two-outcome market: mutually exclusive, collectively
 * exhaustive. The ordinary two-way devig used for a spread or a total
 * applies directly, which is simpler and firmer ground than touchdown
 * props stand on.
 *
 * A play is never offered against a synthetic (positional-average)
 * projection — that is a league-wide guess, not this player's own rate,
 * and staking real units on the gap between a guess and a market price
 * would be pricing the model's own uncertainty as if it were an edge.
 *
 * @param {Array} offers  this game's volume offers from fetchGameProps(),
 *                        i.e. { market, book, player, side, line, price }
 * @returns {Array} both sides of every offer with a matching Over and
 *                  Under at the same book and line, ranked by EV
 */
export function volumePlaysForGame({ game, proj, rosters, offers, ratings }) {
  if (!offers?.length) return []

  const teamAverage = (team) => ratings?.[team]?.ppg ?? 22
  const byPlayer = new Map(rosters.players.map((p) => [normPropName(p.name), p]))

  // An Over and an Under only price against each other when they are the
  // same book's number — mixing books would devig two different markets
  // against one another and manufacture an edge from nothing.
  const groups = new Map()
  for (const o of offers) {
    const key = [normPropName(o.player), o.market, o.book, o.line].join('|')
    if (!groups.has(key)) groups.set(key, { ...o, over: null, under: null })
    groups.get(key)[o.side] = o.price
  }

  const plays = []
  for (const g of groups.values()) {
    if (g.over == null || g.under == null) continue
    const player = byPlayer.get(normPropName(g.player))
    if (!player) continue
    // A book slow to pull a scratched player's line is still pricing a
    // player who cannot play — no genuine edge exists against that, real
    // price or not.
    if (isRuledOut(player.injury)) continue
    const marketDef = VOLUME_MARKETS.find((m) => m.key === g.market)
    if (!marketDef) continue

    const teamPoints = player.team === game.home ? proj.homeTeamTotal : proj.awayTeamTotal
    const opponent = player.team === game.home ? game.away : game.home
    const marginForTeam = player.team === game.home ? proj.margin : -proj.margin
    const v = projectVolume(player, marketDef, { teamPoints, teamAverage: teamAverage(player.team), opponent, marginForTeam })
    if (!v || v.synthetic) continue
    const outcome = v.over(g.line)
    if (!outcome) continue

    const { probs } = devig([g.over, g.under])
    const overWin = outcome.win
    const underWin = Math.max(0, 1 - overWin - outcome.push)

    const base = {
      player: g.player, team: player.team, role: player.role, injury: player.injury,
      market: g.market, marketLabel: marketDef.label, line: g.line, book: g.book,
      mean: v.mean, perGame: v.perGame, games: v.games, statsPriorSeason: player.statsPriorSeason,
      ngs: player.ngs ?? null
    }
    plays.push({
      ...base, key: `${normPropName(g.player)}:${g.market}:over:${g.line}`,
      side: 'over', price: g.over, modelProb: overWin, fair: probs[0],
      ev: expectedValue(overWin, g.over, outcome.push), edge: overWin - probs[0]
    })
    plays.push({
      ...base, key: `${normPropName(g.player)}:${g.market}:under:${g.line}`,
      side: 'under', price: g.under, modelProb: underWin, fair: probs[1],
      ev: expectedValue(underWin, g.under, outcome.push), edge: underWin - probs[1]
    })
  }

  return plays.sort((a, b) => b.ev - a.ev)
}

/* ---------- First quarter ---------- */

/**
 * Share of a game's points scored in the first quarter.
 *
 * Scoring builds through a game: opening drives are scripted and defences
 * are fresh, and the fourth quarter carries catch-up scoring and two-minute
 * drills. Roughly a fifth of the game's points land in the first quarter.
 */
export const FIRST_QUARTER_SHARE = 0.20

/**
 * First-quarter team and game totals.
 *
 * Only team-level markets are offered here. First-quarter PLAYER props need
 * drive-level and snap-level data this app does not have — projecting them
 * from a full-game rate would assume usage is spread evenly through a game,
 * and it is not.
 */
export function projectFirstQuarter(homePoints, awayPoints) {
  const home = homePoints * FIRST_QUARTER_SHARE
  const away = awayPoints * FIRST_QUARTER_SHARE

  const homeDist = quarterPointsDistribution(home)
  const awayDist = quarterPointsDistribution(away)
  const totalDist = convolve(homeDist, awayDist)

  return {
    homeMean: round1(home),
    awayMean: round1(away),
    totalMean: round1(home + away),
    homeDist,
    awayDist,
    totalDist,
    overTotal: (line) => tailAbove(totalDist, line),
    pushTotal: (line) => (Number.isInteger(line) ? (totalDist[line] ?? 0) : 0),
    homeOver: (line) => tailAbove(homeDist, line),
    awayOver: (line) => tailAbove(awayDist, line)
  }
}

/**
 * Distribution over a team's first-quarter points.
 *
 * A first quarter is not a smooth curve. It is overwhelmingly 0, then 7,
 * then 3, and the gaps between are genuinely unreachable — no team scores
 * exactly 1, 2, 4 or 5 points in a quarter. Treating it as continuous
 * returned identical probabilities for a 6.5 and a 9.5 line, which is
 * useless for pricing.
 *
 * So scoring events are Poisson, each event is a touchdown or a field goal,
 * and the possible totals are built by combining them.
 */
export const TOUCHDOWN_FRACTION = 0.58   // of scoring events, not of points

export function quarterPointsDistribution(expectedPoints, maxScores = 4) {
  // Average points per scoring event, from the touchdown/field-goal mix.
  const perScore = TOUCHDOWN_FRACTION * 6.95 + (1 - TOUCHDOWN_FRACTION) * 3
  const lambda = Math.max(0, expectedPoints / perScore)

  const dist = {}
  for (let scores = 0; scores <= maxScores; scores++) {
    const pScores = poissonPmf(scores, lambda)
    if (pScores < 1e-9) continue
    // Within `scores` events, how many were touchdowns.
    for (let tds = 0; tds <= scores; tds++) {
      const pMix = binomialPmf(tds, scores, TOUCHDOWN_FRACTION)
      const points = Math.round(tds * 6.95 + (scores - tds) * 3)
      dist[points] = (dist[points] ?? 0) + pScores * pMix
    }
  }
  return dist
}

function binomialPmf(k, n, p) {
  if (k < 0 || k > n) return 0
  let logC = 0
  for (let i = 1; i <= k; i++) logC += Math.log((n - k + i) / i)
  return Math.exp(logC + k * Math.log(p) + (n - k) * Math.log(1 - p))
}

/** Distribution of the sum of two independent point totals. */
function convolve(a, b) {
  const out = {}
  for (const [x, px] of Object.entries(a)) {
    for (const [y, py] of Object.entries(b)) {
      const s = Number(x) + Number(y)
      out[s] = (out[s] ?? 0) + px * py
    }
  }
  return out
}

/** P(total > line) over a discrete distribution. */
function tailAbove(dist, line) {
  let p = 0
  for (const [points, prob] of Object.entries(dist)) {
    if (Number(points) > line) p += prob
  }
  return Math.min(1, Math.max(0, p))
}

const round1 = (v) => Math.round(v * 10) / 10
const round2 = (v) => Math.round(v * 100) / 100
const round3 = (v) => Math.round(v * 1000) / 1000

/* ------------------------------------------------------------------ */
/* Quarterback interceptions                                           */
/* ------------------------------------------------------------------ */

/** League interceptions per pass attempt — 2.17% in 2024 and 2025, 2.24% in 2026 so far. */
export const LEAGUE_INT_RATE = 0.022

/**
 * How many attempts' worth of league average a quarterback's own
 * interception rate is blended with.
 *
 * Very many, on purpose. Measured on real results, a quarterback's
 * interception rate barely carries over at all: among starters with 250+
 * attempts, last season's rate and this season's correlate at 0.05
 * (2024 to 2025) and 0.02 (2025 to 2026). Walk-forward on every starter's
 * game in 2025 and 2026, his own unshrunk rate predicted "throws one" far
 * worse than assuming league average for everyone (Brier 0.289 vs 0.250);
 * blending at 1,200 attempts was the best tested and only just beats it
 * (pooled 0.2491 vs 0.2498, with chances that matched outcomes to within a
 * few points). Last season's rate added nothing, so it is not used.
 *
 * In practice this means every starter lands between roughly 40% and 60%
 * to throw one — which is what the record says is true.
 */
export const INT_SHRINKAGE_ATTEMPTS = 1200

/**
 * A quarterback's projected interceptions for one game, and his chance of
 * throwing at least one. Interceptions behave like a Poisson count (their
 * game-to-game variance equals their mean in both seasons measured), so
 * P(1+) = 1 - e^-expected.
 *
 * Volume comes from his own attempts per game, pulled toward the role
 * average while the sample is thin — the same rule the yardage projections
 * use. Opponent and game script are deliberately left out: an opponent's
 * interception rate helped in 2025 and hurt in 2026, and a script
 * adjustment made no measurable difference.
 *
 * @returns {null | { expected, prob, rate, interceptions, attempts, games, priorSeason }}
 *   `rate` is his real interceptions per attempt over the sample shown —
 *   reported as-is, never shrunk.
 */
export function projectInterceptions(player) {
  const s = player?.stats
  const games = s?.games ?? 0
  const attempts = s?.passingAttempts ?? 0
  const thrown = s?.passingInterceptions
  if (!(games > 0) || !(attempts > 0) || thrown == null) return null

  const roleAttempts = VOLUME_PRIORS.QB.passingAttempts
  const perGame = attempts / games
  const projectedAttempts = (games * perGame + VOLUME_SHRINKAGE_K * roleAttempts) / (games + VOLUME_SHRINKAGE_K)
  const rate = (thrown + INT_SHRINKAGE_ATTEMPTS * LEAGUE_INT_RATE) / (attempts + INT_SHRINKAGE_ATTEMPTS)
  const expected = projectedAttempts * rate
  return {
    expected: round2(expected),
    prob: poissonAtLeastOne(expected),
    rate: thrown / attempts,
    interceptions: thrown,
    attempts,
    games,
    priorSeason: !!player.statsPriorSeason
  }
}
