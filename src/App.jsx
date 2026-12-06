import { lazy, Suspense, useEffect, useState } from 'react'
import { useRoute } from './lib/router.js'
import { useDataset } from './lib/useDataset.js'
import AppShell from './components/AppShell.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import ScoresView from './views/ScoresView.jsx'
import { Empty } from './components/Controls.jsx'
import { fmtAge } from './lib/format.js'
import { useAlerts } from './lib/useAlerts.js'

// Scores is the landing page — nearly every visit hits it, so it stays in
// the main bundle. Everything else is a tap away at the earliest, so it is
// only fetched once a visitor actually asks for it: Model Lab's internals
// and the per-game props/model panels are real weight (projections,
// simulation, charts) that most visits never touch at all.
const GameView = lazy(() => import('./views/GameView.jsx'))
const CardView = lazy(() => import('./views/CardView.jsx'))
const OddsBoardView = lazy(() => import('./views/OddsBoardView.jsx'))
const TouchdownLabView = lazy(() => import('./views/TouchdownLabView.jsx'))
const TeamsView = lazy(() => import('./views/TeamsView.jsx'))
const TeamView = lazy(() => import('./views/TeamView.jsx'))
const ModelLabView = lazy(() => import('./views/ModelLabView.jsx'))
const PlayerView = lazy(() => import('./views/PlayerView.jsx'))
const WatchlistView = lazy(() => import('./views/WatchlistView.jsx'))

export default function App() {
  const route = useRoute()
  const data = useDataset()
  const alerts = useAlerts(data.loading ? null : data)

  // A scheduled job that quietly stops is the failure nobody notices, so
  // say so everywhere, not only on the Model page.
  // Loaded after first paint: the freshness table reads every data file's
  // timestamp, which the first screen has no other reason to download.
  const [stale, setStale] = useState([])
  const slateKey = data.games.map((g) => g.id).join(',')
  useEffect(() => {
    let alive = true
    import('./lib/freshness.js').then(({ staleSources }) => { if (alive) setStale(staleSources(data.games)) }).catch(() => {})
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- slateKey captures the games
  }, [slateKey])
  const staleNote = stale.length
    ? ` Out of date: ${stale.map((r) => `${r.label.toLowerCase()} (updated ${fmtAge(r.generatedAt)})`).join(', ')} — see Model → Data freshness.`
    : ''
  const footNote = (data.pricesSource === 'simulated'
    ? 'Records, schedule and results are real; sportsbook prices in this build are simulated.'
    : data.pricesSource === 'nflverse'
      ? 'Records, schedule, results and lines are real; lines are the ones nflverse posts for upcoming games, refreshed daily.'
      : 'Prices are live from your configured sportsbook feed.') + staleNote

  return (
    <ErrorBoundary>
      <AppShell route={route} games={data.games} footNote={footNote} alerts={route.view === 'watchlist' ? null : alerts}>
        {data.loading ? (
          <div className="page"><Empty title="Loading the slate">Pulling games, ratings and prices.</Empty></div>
        ) : (
          // Keyed on the route so navigating away from a page that crashed
          // mounts a fresh boundary rather than staying stuck on the error —
          // an error boundary does not clear itself just because its
          // children's props changed.
          <ErrorBoundary key={`${route.view}:${route.param ?? ''}`}>
            <Suspense fallback={<div className="page"><Empty title="Loading">Pulling this page's own code.</Empty></div>}>
              <Router route={route} data={data} />
            </Suspense>
          </ErrorBoundary>
        )}
      </AppShell>
    </ErrorBoundary>
  )
}

function Router({ route, data }) {
  switch (route.view) {
    case 'game': {
      const game = data.games.find((g) => g.id === route.param)
      return game ? <GameView game={game} data={data} /> : <NotFound what="game" />
    }
    case 'team': {
      return <TeamView abbr={route.param} data={data} />
    }
    case 'player':
      return <PlayerView id={route.param} data={data} />
    case 'watchlist':
      return <WatchlistView data={data} />
    case 'card':
      return <CardView data={data} initialTab={route.query?.tab} />
    case 'touchdowns':
      return <TouchdownLabView data={data} />
    // No longer a tab — the Touchdown Lab took its place — but still
    // reachable by link, for when real prices are connected.
    case 'odds':
      return <OddsBoardView data={data} />
    case 'teams':
      return <TeamsView data={data} initialView={route.query?.view} />
    case 'model':
      return <ModelLabView data={data} />
    case 'scores':
    default:
      return <ScoresView data={data} />
  }
}

function NotFound({ what }) {
  return (
    <div className="page">
      <Empty title={`No such ${what}`}>
        That link points at something the current slate does not include. Head back to <a href="#/scores" style={{ color: 'var(--gold)' }}>Scores</a>.
      </Empty>
    </div>
  )
}
