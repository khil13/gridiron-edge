/**
 * alerts.js — in-app alerts for the games, teams and players a visitor
 * watches, worked out from data the app already loads each visit: the
 * slate (lines, projections, quarterback changes, wind alerts, scores) and
 * this week's official injury report.
 *
 * They appear when the app is opened; nothing is pushed to a phone — that
 * needs a server holding each visitor's subscription, which this static
 * site does not have. Each alert has a stable id so "seen" sticks.
 */

const SPREAD_MOVE = 1
const TOTAL_MOVE = 1.5
const SOON_MS = 24 * 3600e3

const signed = (n) => (n > 0 ? `+${n}` : `${n}`)

/** What to remember about a game when it is first watched. */
export function watchSnapshot(game, now = Date.now()) {
  return {
    id: game.id,
    home: game.home,
    away: game.away,
    kickoff: game.kickoff ?? null,
    spreadHome: game.market && !game.market.simulated ? game.market.consensus?.spreadHome ?? null : null,
    total: game.market && !game.market.simulated ? game.market.consensus?.total ?? null : null,
    at: new Date(now).toISOString()
  }
}

/**
 * @param {object} opts
 * @param {object} opts.watchlist  { games: {id: snapshot}, teams: [abbr], players: {id: {name, team}} }
 * @param {Array}  opts.games      the slate (useDataset games)
 * @param {object} [opts.report]   injury-report.json, only when it covers this week
 * @returns {Array<{ id, kind, title, text, href, tone }>}
 */
export function buildAlerts({ watchlist, games = [], report = null, now = Date.now() }) {
  const out = []
  const byId = new Map(games.map((g) => [g.id, g]))
  const nextGameOf = (team) => games.filter((g) => (g.home === team || g.away === team) && g.status !== 'final')
    .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))[0] ?? null

  for (const snap of Object.values(watchlist?.games ?? {})) {
    const g = byId.get(snap.id)
    const name = `${snap.away} @ ${snap.home}`
    const link = `game/${snap.id}`
    if (!g) continue
    if (g.status === 'final') {
      out.push({ id: `final:${g.id}`, kind: 'final', title: name, text: `Final: ${g.away} ${g.awayScore}, ${g.home} ${g.homeScore}.`, href: link, tone: 'quiet' })
      continue
    }
    const real = g.market && !g.market.simulated
    const sp = real ? g.market.consensus?.spreadHome : null
    if (sp != null && snap.spreadHome != null && Math.abs(sp - snap.spreadHome) >= SPREAD_MOVE) {
      out.push({ id: `spread:${g.id}:${sp}`, kind: 'line', title: name, text: `Spread moved from ${g.home} ${signed(snap.spreadHome)} to ${signed(sp)} since you started watching.`, href: link, tone: 'chalk' })
    }
    const tot = real ? g.market.consensus?.total : null
    if (tot != null && snap.total != null && Math.abs(tot - snap.total) >= TOTAL_MOVE) {
      out.push({ id: `total:${g.id}:${tot}`, kind: 'line', title: name, text: `Total moved from ${snap.total} to ${tot} since you started watching.`, href: link, tone: 'chalk' })
    }
    const t = g.kickoff ? new Date(g.kickoff).getTime() - now : null
    if (t != null && t > 0 && t <= SOON_MS) {
      out.push({ id: `soon:${g.id}`, kind: 'kickoff', title: name, text: 'Kicks off within 24 hours. Inactives are announced 90 minutes before kickoff.', href: link, tone: 'quiet' })
    }
    for (const side of ['home', 'away']) {
      const c = g.projection?.qbOut?.[side]
      if (c) out.push({ id: `qb:${g.id}:${c.name}`, kind: 'injury', title: name, text: `${g[side]}'s regular starter ${c.name} ${c.reason === 'projected-starter' ? 'is not the listed starter' : 'is Out'}${c.backup ? `; ${c.backup} expected` : ''}.`, href: link, tone: 'live' })
    }
    if (g.windAlert) out.push({ id: `wind:${g.id}`, kind: 'weather', title: name, text: `Forecast wind ${Math.round(g.windAlert.forecastMph ?? 0)} mph at kickoff.`, href: link, tone: 'chalk' })
  }

  for (const team of watchlist?.teams ?? []) {
    const listed = (report?.teams?.[team] ?? []).filter((p) => p.status === 'Out' || p.status === 'Doubtful')
    if (report && listed.length) {
      const names = listed.map((p) => `${p.name} (${p.position}, ${p.status})`)
      out.push({ id: `inj:${team}:${report.season}:${report.week}:${listed.map((p) => p.name + p.status).join(',')}`, kind: 'injury', title: team,
        text: `Week ${report.week} report: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}.`, href: `team/${team}`, tone: 'live' })
    }
    const g = nextGameOf(team)
    const side = g ? (g.home === team ? 'home' : 'away') : null
    const c = side ? g.projection?.qbOut?.[side] : null
    if (c) out.push({ id: `qb:${g.id}:${c.name}`, kind: 'injury', title: team, text: `${c.name} ${c.reason === 'projected-starter' ? 'is not the listed starter' : 'is Out'} for ${g.away} @ ${g.home}${c.backup ? `; ${c.backup} expected` : ''}.`, href: `game/${g.id}`, tone: 'live' })
  }

  for (const [id, p] of Object.entries(watchlist?.players ?? {})) {
    const entry = report ? (report.teams?.[p.team] ?? []).find((x) => x.name === p.name) : null
    if (entry?.status) {
      out.push({ id: `pinj:${id}:${report.season}:${report.week}:${entry.status}`, kind: 'injury', title: p.name,
        text: `${entry.status} on the week ${report.week} report${entry.injury ? ` (${entry.injury})` : ''}${entry.practiceStatus ? `; ${entry.practiceStatus.toLowerCase()}` : ''}.`, href: `player/${id}`, tone: entry.status === 'Questionable' ? 'chalk' : 'live' })
    }
  }

  // One alert per id (a QB change can come from a watched game and team).
  const seen = new Set()
  return out.filter((a) => (seen.has(a.id) ? false : seen.add(a.id)))
}
