import { useEffect } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Badge, Empty } from '../components/Controls.jsx'
import { useStore } from '../lib/store.jsx'
import { useAlerts } from '../lib/useAlerts.js'
import { getTeam } from '../data/teams.js'
import { href } from '../lib/router.js'
import { fmtAge } from '../lib/format.js'

/**
 * Everything the visitor watches, and its alerts. Opening this page marks
 * the alerts seen. Kept in this browser only.
 */
export default function WatchlistView({ data }) {
  const { watchlist, dispatch } = useStore()
  const alerts = useAlerts(data)
  const unseenIds = alerts.unseen.map((a) => a.id).join('|')
  useEffect(() => {
    if (unseenIds) dispatch({ type: 'markAlertsSeen', ids: unseenIds.split('|') })
  }, [unseenIds, dispatch])

  const games = Object.values(watchlist.games)
  const players = Object.entries(watchlist.players)
  const empty = !games.length && !watchlist.teams.length && !players.length

  return (
    <div className="page stack">
      <div>
        <div className="eyebrow">Kept in this browser</div>
        <h1 style={{ fontSize: 'var(--t-2xl)', margin: '4px 0' }}>Watchlist</h1>
        <p className="dim" style={{ fontSize: 12, maxWidth: '75ch', margin: 0 }}>
          Watch a game, team or player from its page. Alerts — a line move of a point or more (1.5 on totals) since you
          started watching, a quarterback change, a wind alert, kickoff within a day, and this week&apos;s official injury
          report — show here and in a bar at the top when you open the app. Nothing is sent to your phone: push alerts
          need a server, which this static site does not have.
        </p>
      </div>

      {empty ? (
        <Empty title="Nothing watched yet">Use the ☆ Watch button on any game, team or player page.</Empty>
      ) : (
        <>
          <section className="panel">
            <div className="panel-head"><h2 style={{ fontSize: 'var(--t-lg)' }}>Alerts</h2></div>
            <div style={{ padding: '0 var(--s4) var(--s4)' }}>
              {alerts.all.length === 0 ? <p className="dim" style={{ fontSize: 12 }}>Nothing new on what you watch.</p> : (
                <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s3)' }}>
                  {alerts.all.map((a) => (
                    <li key={a.id} style={{ fontSize: 13 }}>
                      <Badge tone={a.tone}>{a.kind}</Badge>{' '}
                      <a href={href(a.href)} style={{ color: 'var(--bone)' }}>{a.title}</a>
                      <span className="dim"> — {a.text}</span>
                      {a.unseen && <span style={{ color: 'var(--gold)', fontSize: 11 }}> · new</span>}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section className="panel">
            <div className="panel-head"><h2 style={{ fontSize: 'var(--t-lg)' }}>Watching</h2></div>
            <div style={{ padding: '0 var(--s4) var(--s4)', display: 'grid', gap: 'var(--s3)', fontSize: 13 }}>
              {games.map((g) => (
                <div key={g.id} className="row gap-3" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                  <TeamMark abbr={g.away} size={18} /><TeamMark abbr={g.home} size={18} />
                  <a href={href(`game/${g.id}`)} style={{ color: 'var(--bone)' }}>{g.away} @ {g.home}</a>
                  <span className="dim" style={{ fontSize: 11 }}>watching since {fmtAge(g.at)}{g.spreadHome != null ? ` at ${g.home} ${g.spreadHome > 0 ? '+' : ''}${g.spreadHome}` : ''}</span>
                  <button className="btn ghost" onClick={() => dispatch({ type: 'toggleWatchGame', game: g })}>Remove</button>
                </div>
              ))}
              {watchlist.teams.map((t) => (
                <div key={t} className="row gap-3" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                  <TeamMark abbr={t} size={18} />
                  <a href={href(`team/${t}`)} style={{ color: 'var(--bone)' }}>{getTeam(t).full}</a>
                  <button className="btn ghost" onClick={() => dispatch({ type: 'toggleWatchTeam', abbr: t })}>Remove</button>
                </div>
              ))}
              {players.map(([id, p]) => (
                <div key={id} className="row gap-3" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
                  <TeamMark abbr={p.team} size={18} />
                  <a href={href(`player/${id}`)} style={{ color: 'var(--bone)' }}>{p.name}</a>
                  <button className="btn ghost" onClick={() => dispatch({ type: 'toggleWatchPlayer', player: { id, ...p } })}>Remove</button>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
