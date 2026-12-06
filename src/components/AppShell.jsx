import { useStore } from '../lib/store.jsx'
import { href } from '../lib/router.js'
import TickerRail from './TickerRail.jsx'
import BetSlip from './BetSlip.jsx'
import { AlertsBar } from './Watch.jsx'
import { IconScores, IconCard, IconTouchdown, IconModel, IconTeams, IconSlip } from './Icons.jsx'

const NAV = [
  { view: 'scores', label: 'Scores', Icon: IconScores },
  { view: 'card', label: 'Card', Icon: IconCard },
  { view: 'touchdowns', label: 'TD Lab', Icon: IconTouchdown },
  { view: 'model', label: 'Model', Icon: IconModel },
  { view: 'teams', label: 'Teams', Icon: IconTeams }
]

export default function AppShell({ route, games, children, footNote, alerts }) {
  const { slip, dispatch } = useStore()
  const current = route.view === 'game' || route.view === 'team' ? null : route.view

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">Skip to content</a>

      <nav className="rail" aria-label="Primary">
        <a className="rail-mark" href={href('scores')} aria-label="Gridiron Edge home">GE</a>
        {NAV.map(({ view, label, Icon }) => (
          <a
            key={view}
            className="rail-link"
            href={href(view)}
            aria-current={current === view ? 'page' : undefined}
          >
            <Icon className="rail-glyph" />
            <span className="rail-label">{label}</span>
          </a>
        ))}
      </nav>

      <div className="main">
        <TickerRail games={games} />
        <AlertsBar alerts={alerts} />
        <main id="main-content" tabIndex={-1}>
          {children}
        </main>
        <footer className="foot">
          <p style={{ marginTop: 0 }}>
            <strong style={{ color: 'var(--bone-dim)' }}>Gridiron Edge</strong> — an open-source NFL scores
            and market-analytics build. {footNote}
          </p>
          <p>
            Model output is an estimate, not advice. Nothing here places a wager or moves money.
            If betting has stopped being fun, the US national helpline is 1-800-522-4700.
          </p>
        </footer>
      </div>

      {slip.length > 0 && (
        <button className="slip-toggle" onClick={() => dispatch({ type: 'toggleSlip', open: true })}>
          <IconSlip width={16} height={16} />
          Slip · {slip.length}
        </button>
      )}
      <BetSlip />
    </div>
  )
}
