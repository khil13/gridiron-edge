import { useMemo, useState } from 'react'
import GameCard from '../components/GameCard.jsx'
import { Tabs, Empty, Badge } from '../components/Controls.jsx'
import { fmtDay, dayKey, relativeDay, fmtOdds } from '../lib/format.js'
import { getTeam } from '../data/teams.js'
import { href } from '../lib/router.js'
import { teamRecord } from '../lib/ratings.js'

/**
 * The front page. Games first, always — the analytics live one tap deeper.
 * The only thing promoted above the slate is the handful of plays where the
 * model and the market disagree most, because that is what this app is for.
 */
export default function ScoresView({ data }) {
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')

  // Matches an abbreviation, a city, or a nickname — "chi", "bears" and
  // "chicago" all find the same game, since nobody reliably remembers which
  // of those the app expects.
  const searched = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return data.games
    const teamMatches = (abbr) => {
      const team = getTeam(abbr)
      return (
        abbr.toLowerCase().includes(q) ||
        team.location.toLowerCase().includes(q) ||
        team.name.toLowerCase().includes(q)
      )
    }
    return data.games.filter((g) => teamMatches(g.home) || teamMatches(g.away))
  }, [data.games, search])

  const counts = useMemo(() => ({
    all: searched.length,
    live: searched.filter((g) => g.status === 'live').length,
    scheduled: searched.filter((g) => g.status === 'scheduled').length,
    final: searched.filter((g) => g.status === 'final').length
  }), [searched])

  const visible = useMemo(
    () => (filter === 'all' ? searched : searched.filter((g) => g.status === filter)),
    [searched, filter]
  )

  const byDay = useMemo(() => {
    const map = new Map()
    for (const g of [...visible].sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))) {
      const k = dayKey(g.kickoff)
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(g)
    }
    return [...map.entries()]
  }, [visible])

  const topEdges = data.board.filter((p) => p.qualified).slice(0, 4)

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="row gap-2" style={{ marginBottom: 2 }}>
            {data.source === 'espn' ? (
              <span className="badge live"><span className="live-dot" /> Live data</span>
            ) : (
              <span className="badge quiet">Bundled data</span>
            )}
            <span className="eyebrow">{data.label}</span>
          </div>
          <h1 className="page-title">Scores</h1>
        </div>
        <div className="row gap-3" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="field" style={{ minWidth: 160 }}>
            <label><span>Find a team</span></label>
            <input
              type="text"
              placeholder="Bears, CHI, Chicago..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoComplete="off"
              spellCheck="false"
            />
          </div>
          <Tabs
            value={filter}
            onChange={setFilter}
            tabs={[
              { value: 'all', label: 'All', count: counts.all },
              { value: 'live', label: 'Live', count: counts.live },
              { value: 'scheduled', label: 'Upcoming', count: counts.scheduled },
              { value: 'final', label: 'Final', count: counts.final }
            ]}
          />
        </div>
      </header>

      {data.warnings?.map((w) => {
        // A stale slate is not a footnote: every number on the page is wrong
        // about the present, so it gets the loud treatment.
        const severe = /days ago/.test(w)
        return (
          <div
            key={w}
            className="panel"
            style={{
              padding: 'var(--s3) var(--s4)',
              marginBottom: 'var(--s4)',
              borderColor: severe ? 'rgba(255,90,71,0.5)' : 'rgba(242,193,78,0.35)'
            }}
          >
            <span className="row gap-2" style={{ alignItems: 'flex-start' }}>
              {severe && <Badge tone="live">Out of date</Badge>}
              <span
                className="mono grow"
                style={{ fontSize: 12, color: severe ? 'var(--flare)' : 'var(--gold)', minWidth: 0 }}
              >
                {w}
              </span>
            </span>
          </div>
        )
      })}

      {topEdges.length > 0 && (
        <section style={{ marginBottom: 'var(--s6)' }}>
          <div className="row spread-between" style={{ marginBottom: 'var(--s3)' }}>
            <div>
              <div className="eyebrow">Where the model disagrees most</div>
              <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Today&apos;s biggest edges</h2>
            </div>
            <a className="btn ghost" href={href('odds')}>Full board</a>
          </div>
          <div className="edge-strip" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 'var(--s4)' }}>
            {topEdges.map((p) => (
              <a key={p.id} className="edge-hero" href={href(`game/${p.gameId}`)}>
                <div className="mono dim" style={{ fontSize: 11, marginBottom: 8 }}>{p.matchup}</div>
                <div className="team-name" style={{ fontSize: 'var(--t-xl)', marginBottom: 6, letterSpacing: '-0.01em' }}>{p.label}</div>
                <div className="row gap-2">
                  <span className="mono market">{fmtOdds(p.price)}</span>
                  <span className="dim mono" style={{ fontSize: 11 }}>{p.book}</span>
                </div>
                <div style={{ marginTop: 'var(--s3)' }}>
                  <Badge tone="edge">+{(p.ev * 100).toFixed(1)}% EV</Badge>
                </div>
              </a>
            ))}
          </div>
        </section>
      )}

      {byDay.length === 0 && (
        <Empty title={search.trim() ? `No match for "${search.trim()}"` : filter === 'live' ? 'Nothing in progress right now' : 'No games match that filter'}>
          {search.trim()
            ? 'Try a team’s city, name, or abbreviation — or clear the search to see the full slate.'
            : filter === 'live'
              ? data.source === 'espn'
                ? 'Scores are coming from ESPN and no game is currently being played. This page refreshes itself while a game is live.'
                : 'This build is showing the bundled slate, which has fixed results and never goes live.'
              : 'Try the All tab, or check back when the next slate posts.'}
        </Empty>
      )}

      {byDay.map(([day, games]) => (
        <section key={day} style={{ marginBottom: 'var(--s6)' }}>
          <div className="row gap-3" style={{ marginBottom: 'var(--s3)' }}>
            <h2 style={{ fontSize: 'var(--t-base)', letterSpacing: '0.02em' }}>{fmtDay(games[0].kickoff)}</h2>
            {relativeDay(games[0].kickoff) && <Badge tone="chalk">{relativeDay(games[0].kickoff)}</Badge>}
            <span className="dim mono" style={{ fontSize: 11 }}>{games.length} game{games.length === 1 ? '' : 's'}</span>
          </div>
          <div className="card-grid">
            {games.map((g) => <GameCard key={g.id} game={g} recordOf={(abbr) => teamRecord(data.ratings?.[abbr], data.ratingsState?.applied)} />)}
          </div>
        </section>
      ))}
    </div>
  )
}
