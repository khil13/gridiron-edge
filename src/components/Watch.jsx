import { useStore } from '../lib/store.jsx'
import { watchSnapshot } from '../lib/alerts.js'
import { href } from '../lib/router.js'

/**
 * Follow a game, team or player. Kept on this device; alerts show when the
 * app is opened (alerts.js).
 */
export function WatchButton({ game, team, player }) {
  const { watchlist, dispatch } = useStore()
  const on = game ? !!watchlist.games[game.id] : team ? watchlist.teams.includes(team) : !!watchlist.players[player?.id]
  const toggle = () => {
    if (game) dispatch({ type: 'toggleWatchGame', game: watchSnapshot(game) })
    else if (team) dispatch({ type: 'toggleWatchTeam', abbr: team })
    else if (player) dispatch({ type: 'toggleWatchPlayer', player })
  }
  return (
    <span className="row gap-2" style={{ alignItems: 'center' }}>
      <button className={on ? 'btn' : 'btn ghost'} aria-pressed={on} onClick={toggle} title="Alerts show at the top of the app when you open it">
        {on ? '★ Watching' : '☆ Watch'}
      </button>
      {on && <a href={href('watchlist')} className="dim" style={{ fontSize: 12 }}>Watchlist</a>}
    </span>
  )
}

/** A slim bar above the page when watched items have alerts not yet seen. */
export function AlertsBar({ alerts }) {
  const { dispatch } = useStore()
  if (!alerts?.unseen?.length) return null
  const first = alerts.unseen[0]
  return (
    <div className="panel" role="status" style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--s3)', alignItems: 'center', padding: 'var(--s2) var(--s4)', margin: 'var(--s3) var(--s4) 0', fontSize: 12 }}>
      <strong style={{ color: 'var(--gold)' }}>{alerts.unseen.length} watchlist alert{alerts.unseen.length === 1 ? '' : 's'}</strong>
      <span className="dim" style={{ minWidth: 0, flex: '1 1 200px' }}>{first.title}: {first.text}</span>
      <a className="btn ghost" href={href('watchlist')}>View</a>
      <button className="btn ghost" onClick={() => dispatch({ type: 'markAlertsSeen', ids: alerts.unseen.map((a) => a.id) })}>Dismiss</button>
    </div>
  )
}
