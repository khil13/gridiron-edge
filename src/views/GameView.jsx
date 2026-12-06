import { useMemo, useState } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import EdgeRail from '../components/EdgeRail.jsx'
import { WinProbChart, Sparkline, ProbBar, StatBar, Histogram } from '../components/Charts.jsx'
import { Tabs, Badge, Empty } from '../components/Controls.jsx'
import { IconBack } from '../components/Icons.jsx'
import { WatchButton } from '../components/Watch.jsx'
import { getTeam } from '../data/teams.js'
import { teamRecord } from '../lib/ratings.js'
import { useStore } from '../lib/store.jsx'
import { useGameSummary, useGameWeather } from '../lib/useDataset.js'
import { travelMilesFor, stadiumFor } from '../data/stadiums.js'
import { groupTeamStats } from '../lib/boxscore.js'
import FieldGraphic from '../components/FieldGraphic.jsx'
import PropsTab from './PropsTab.jsx'
import MatchupTab from './MatchupTab.jsx'
import DivisionalTab from './DivisionalTab.jsx'
import HistoryTab from './HistoryTab.jsx'
import InjuriesTab from './InjuriesTab.jsx'
import FirstHalfPanel from '../components/FirstHalf.jsx'
import RecordedPicks from '../components/RecordedPicks.jsx'
import { qbChangeText, reportCoversSlate } from '../lib/injuries.js'
import injuryReport from '../data/generated/injury-report.json'
import { isDivisional } from '../lib/divisional.js'
import { windAlertText } from '../lib/windAlert.js'
import { toSlipLeg } from '../lib/edges.js'
import { winProbabilityPath, liveWinProbability } from '../lib/model.js'
import {
  fmtOdds, fmtSpread, fmtPct, fmtSigned, fmtKickoff, fmtDay, fmtShortDay, fmtTime, fmtMoney, readable
} from '../lib/format.js'
import { href } from '../lib/router.js'

export default function GameView({ game, data }) {
  const [tab, setTab] = useState('overview')
  const { settings } = useStore()
  const home = getTeam(game.home)
  const away = getTeam(game.away)
  const isFinal = game.status === 'final'
  const isLive = game.status === 'live'
  const proj = game.projection

  // Fetched once here (rather than inside StatsTab) so the live win
  // probability above can use the real possession/red-zone situation too,
  // not just whichever tab happens to be open.
  const gameSummary = useGameSummary(game, data.source)
  const situation = gameSummary.summary?.situation ?? null
  const possessionSide =
    situation?.possession === game.home ? 'home' : situation?.possession === game.away ? 'away' : null

  // A pregame probability left on screen during a live game reads as a
  // current estimate, which is worse than showing nothing.
  const live = useMemo(() => {
    if (!isLive || !proj) return null
    return liveWinProbability(
      game.homeScore, game.awayScore, game.period, game.clock, proj.margin, settings,
      situation ? { isRedZone: situation.isRedZone, possessionSide } : null
    )
  }, [isLive, proj, game.homeScore, game.awayScore, game.period, game.clock, settings, situation, possessionSide])

  const path = useMemo(() => {
    if (!isFinal || !proj) return null
    const seed = [...game.id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7)
    return winProbabilityPath(proj.homeWinProb, game.homeScore - game.awayScore, seed)
  }, [game, proj, isFinal])

  return (
    <div className="page">
      <div className="row gap-3" style={{ justifyContent: 'space-between', flexWrap: 'wrap', marginBottom: 'var(--s4)' }}>
        <a className="btn ghost" href={href('scores')}>
          <IconBack width={14} height={14} /> All games
        </a>
        <WatchButton game={game} />
      </div>

      <header
        className="panel"
        style={{
          padding: 'var(--s5) var(--s4)',
          marginBottom: 'var(--s4)',
          background: `linear-gradient(100deg, ${tintOf(away.primary)}, transparent 42%, transparent 58%, ${tintOf(home.primary)})`
        }}
      >
        <div
          className="row spread-between gap-3"
          style={{ marginBottom: 'var(--s4)', flexWrap: 'wrap' }}
        >
          <span className="eyebrow">
            {game.title || (game.preseason ? 'Preseason' : 'Regular season')} · {fmtDay(game.kickoff)}
          </span>
          {game.venue && <span className="eyebrow">{game.venue}</span>}
        </div>

        <div className="row spread-between gap-4 gh-grid">
          <Side team={away} score={game.awayScore} show={isFinal || isLive} align="left" record={teamRecord(data.ratings?.[away.abbr], data.ratingsState?.applied)} />
          <div className="gh-middle" style={{ textAlign: 'center', flex: '0 0 auto' }}>
            <div className="eyebrow row gap-2" style={{ justifyContent: 'center' }}>
              {isLive && <span className="live-dot" />}
              {isFinal ? 'Final' : isLive ? 'Live' : 'Kickoff'}
            </div>
            <div className="mono" style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>
              {isFinal
                ? `${game.awayScore}–${game.homeScore}`
                : isLive
                  ? `Q${game.period ?? 1} ${game.clock ?? ''}`.trim()
                  : fmtTime(game.kickoff)}
            </div>
          </div>
          <Side team={home} score={game.homeScore} show={isFinal || isLive} align="right" record={teamRecord(data.ratings?.[home.abbr], data.ratingsState?.applied)} />
        </div>

        {proj && (
          <div style={{ marginTop: 'var(--s5)' }}>
            <div className="row spread-between mono" style={{ fontSize: 11, marginBottom: 6 }}>
              <span style={{ color: readable(away.primary) }}>
                {away.abbr} {fmtPct(live ? live.away : proj.awayWinProb, 0)}
              </span>
              <span className="eyebrow">
                {live ? `Live · ${live.minutesLeft} min left` : isFinal ? 'Pregame model' : 'Model win probability'}
              </span>
              <span style={{ color: readable(home.primary) }}>
                {fmtPct(live ? live.home : proj.homeWinProb, 0)} {home.abbr}
              </span>
            </div>
            <ProbBar
              home={live ? live.home : proj.homeWinProb}
              away={live ? live.away : proj.awayWinProb}
              homeColor={home.primary}
              awayColor={away.primary}
            />
            {game.windAlert && (
              <p style={{ fontSize: 11, marginBottom: 0, marginTop: 6 }}>
                <Badge tone="chalk">Wind alert</Badge>{' '}
                <span className="dim">{windAlertText(game.windAlert)}</span>
              </p>
            )}
            {(proj.qbOut?.home || proj.qbOut?.away) && (
              <p className="dim" style={{ fontSize: 11, marginBottom: 0, marginTop: 6 }}>
                {[['home', home.abbr], ['away', away.abbr]].map(([side, abbr]) => proj.qbOut[side] && (
                  <span key={side}>{qbChangeText(abbr, proj.qbOut[side])} </span>
                ))}
                The number above is adjusted for it — see the Model tab for how much.
              </p>
            )}
            {live?.redZonePossession && (
              <p className="dim" style={{ fontSize: 11, marginBottom: 0, marginTop: 6 }}>
                {possessionSide === 'home' ? home.abbr : away.abbr} has the ball in the red zone — the
                number above is nudged toward them for it.
              </p>
            )}
            {live?.lowConfidence && (
              <p className="dim" style={{ fontSize: 11, marginBottom: 0, marginTop: 6 }}>
                One score inside two minutes turns on timeouts and exact field position outside the
                red zone, neither of which this sees. Treat the number loosely.
              </p>
            )}
          </div>
        )}
      </header>

      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'overview', label: 'Overview' },
          ...(isLive || isFinal ? [{ value: 'stats', label: 'Stats' }] : []),
          { value: 'odds', label: 'Odds', count: game.market?.books?.length },
          ...(isFinal ? [] : [{ value: 'matchup', label: 'Matchup' }, { value: 'injuries', label: 'Injuries' }, { value: 'props', label: 'Props' }]),
          ...(isDivisional(game.home, game.away) ? [{ value: 'divisional', label: 'Divisional History' }] : []),
          { value: 'history', label: 'History' },
          { value: 'model', label: 'Model' }
        ]}
      />

      <div style={{ marginTop: 'var(--s4)' }}>
        {tab === 'overview' && <Overview game={game} path={path} data={data} />}
        {tab === 'stats' && <StatsTab game={game} data={data} gameSummary={gameSummary} />}
        {tab === 'matchup' && <MatchupTab game={game} data={data} />}
        {tab === 'injuries' && <InjuriesTab game={game} data={data} />}
        {tab === 'props' && <PropsTab game={game} data={data} />}
        {tab === 'divisional' && <DivisionalTab game={game} final={isFinal} />}
        {tab === 'history' && <HistoryTab game={game} season={data.season} />}
        {tab === 'odds' && <OddsTab game={game} />}
        {tab === 'model' && <ModelTab game={game} data={data} />}
      </div>
    </div>
  )
}

const moved = (movement) => new Set(movement.map((m) => m.spreadHome)).size > 1

const tintOf = (hex) => {
  const h = hex.replace('#', '')
  const n = parseInt(h, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, 0.18)`
}

function Side({ team, score, show, align, record }) {
  return (
    <a
      href={href(`team/${team.abbr}`)}
      className="grow gh-side"
      data-align={align}
      style={{ minWidth: 0, display: 'block' }}
    >
      {/* Logo always comes first in the DOM. Mirroring it for the home side
          looked right in two desktop columns, but once both sides stack
          full-width on a phone the two teams interleave: one logo on the
          left with its name on the right, the next reversed. Desktop gets
          the mirror back with row-reverse instead. */}
      <div className="row gap-3 gh-row">
        <TeamMark abbr={team.abbr} size={40} />
        <div className="gh-name" style={{ minWidth: 0 }}>
          <div className="eyebrow truncate">{team.location}</div>
          <h1 style={{ fontSize: 'var(--t-xl)' }} className="truncate">{team.name}</h1>
          {record && <div className="mono dim" style={{ fontSize: 11 }}>{record.text}{record.lastSeason ? ' last season' : ''}</div>}
        </div>
        {show && <div className="team-score gh-score">{score}</div>}
      </div>
    </a>
  )
}

/* ---------------- Overview ---------------- */

function Overview({ game, path, data }) {
  const home = getTeam(game.home)
  const away = getTeam(game.away)
  const proj = game.projection
  const consensus = game.market?.books?.find((b) => b.sharp) || game.market?.books?.[0]
  const hr = data.ratings[game.home]
  const ar = data.ratings[game.away]

  return (
    <div style={{ display: 'grid', gap: 'var(--s4)', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))' }}>
      {consensus && proj && (
        <section className="panel" style={{ gridColumn: '1 / -1' }}>
          <div className="panel-head">
            <div>
              <div className="eyebrow">Market vs model</div>
              <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>
                {Math.abs(consensus.spread.home.line - proj.modelSpreadHome).toFixed(1)} points apart
              </h2>
            </div>
            <span className="mono dim" style={{ fontSize: 11 }}>Home spread · {consensus.name}</span>
          </div>
          <div style={{ padding: 'var(--s5) var(--s5) var(--s4)' }}>
            <EdgeRail
              marketLine={consensus.spread.home.line}
              modelLine={proj.modelSpreadHome}
              home={game.home}
              away={game.away}
            />
            <p className="dim" style={{ fontSize: 12, marginBottom: 0, marginTop: 'var(--s4)' }}>
              The market posts {home.abbr} at <span className="market mono">{fmtSpread(consensus.spread.home.line)}</span>.
              The model would post <span className="model mono">{fmtSpread(Math.round(proj.modelSpreadHome * 10) / 10)}</span>.
              {game.preseason && ' Preseason projections are deliberately pulled toward a pick’em — starters play a handful of snaps.'}
            </p>
          </div>
        </section>
      )}

      {path && (
        <section className="panel" style={{ gridColumn: '1 / -1' }}>
          <div className="panel-head">
            <div>
              <div className="eyebrow">Win probability</div>
              <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>How the game turned</h2>
            </div>
            <Badge tone="quiet">Simulated path</Badge>
          </div>
          <div style={{ padding: 'var(--s4)' }}>
            <WinProbChart path={path} homeColor={home.primary} awayColor={away.primary} />
            <div className="row spread-between mono dim" style={{ fontSize: 10, marginTop: 6 }}>
              <span>Q1</span><span>Q2</span><span>Q3</span><span>Q4</span>
            </div>
            <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
              Reconstructed from the pregame number and the final score. Wire real drive data
              into <span className="mono">winProbabilityPath</span> to replace it.
            </p>
          </div>
        </section>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Season profile</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Head to head</h2>
          </div>
        </div>
        <div style={{ padding: 'var(--s4)' }}>
          <StatBar label="Rating" away={ar.elo - 1200} home={hr.elo - 1200}
                   awayColor={away.primary} homeColor={home.primary}
                   format={(v) => Math.round(v + 1200)} />
          <StatBar label="Pts for" away={ar.ppg} home={hr.ppg}
                   awayColor={away.primary} homeColor={home.primary}
                   format={(v) => v.toFixed(1)} />
          <StatBar label="Pts vs" away={30 - ar.papg} home={30 - hr.papg}
                   awayColor={away.primary} homeColor={home.primary}
                   format={(v) => (30 - v).toFixed(1)} />
          <StatBar label="2025 W" away={ar.wins} home={hr.wins}
                   awayColor={away.primary} homeColor={home.primary} />
          <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
            Points for and against are derived from each team&apos;s rating, not observed box scores.
          </p>
        </div>
      </section>

      <RecordedPicks game={game} />

      {game.status !== 'final' && <Conditions game={game} data={data} />}

      {game.market && (game.market.movement?.length > 0 || game.market.observedOnly) && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <div className="eyebrow">Line movement</div>
              <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>
                {game.home}{' '}
                {game.market.movement?.length > 0
                  ? `${fmtSpread(game.market.open.spreadHome)} → ${fmtSpread(game.market.consensus.spreadHome)}`
                  : fmtSpread(game.market.consensus.spreadHome)}
              </h2>
            </div>
            {game.market.simulated ? (
              <Badge tone="quiet">Simulated</Badge>
            ) : game.market.source === 'nflverse' ? (
              <Badge tone="quiet">Posted line · daily</Badge>
            ) : (
              <Badge tone="edge">Observed live</Badge>
            )}
          </div>
          <div style={{ padding: 'var(--s4)' }}>
            {moved(game.market.movement) ? (
              <>
                <Sparkline values={game.market.movement.map((m) => m.spreadHome)} height={54} />
                <div className="row spread-between mono dim" style={{ fontSize: 10, marginTop: 6 }}>
                  <span>Open{game.market.movement[0]?.at ? ` · ${fmtShortDay(game.market.movement[0].at)}` : ''}</span>
                  <span>Now{game.market.movement.at(-1)?.at ? ` · ${fmtShortDay(game.market.movement.at(-1).at)}` : ''}</span>
                </div>
              </>
            ) : (
              <p className="dim" style={{ fontSize: 12, margin: 0 }}>
                {game.market.simulated
                  ? 'The number has not moved since it was posted. Either the market is confident or nobody has bet into it yet.'
                  : game.market.source === 'nflverse'
                    ? `The posted spread has not moved since it was first recorded${game.market.firstSeen ? ` (${fmtShortDay(game.market.firstSeen)})` : ''}.`
                    : game.market.observedCount > 0
                    ? 'Tracking this game’s real price — no move yet since this session started watching.'
                    : 'Just started tracking this game’s real price. Check back as it updates.'}
              </p>
            )}
            {game.market.source === 'nflverse' ? (
              <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
                The real posted line, recorded once a day
                {game.market.firstSeen ? ` since ${fmtShortDay(game.market.firstSeen)}` : ''}
                {game.market.movement?.length > 1 ? ` — ${game.market.movement.length - 1} change${game.market.movement.length === 2 ? '' : 's'}` : ''}
                {game.market.open?.total != null && game.market.consensus.total != null && game.market.open.total !== game.market.consensus.total
                  ? `; total ${game.market.open.total} → ${game.market.consensus.total}` : ''}.
                Moves within a day are not captured.
              </p>
            ) : game.market.simulated ? (
              <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
                This app has no real historical odds feed, so this curve is generated toward the
                current simulated price rather than observed — not real market movement.
              </p>
            ) : (
              <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
                Real price points seen while this session had the game open — not the market&apos;s
                full history since it opened, which needs a paid historical-odds feed this app
                doesn&apos;t have.
              </p>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

/* ---------------- Odds ---------------- */

function OddsTab({ game }) {
  const { dispatch } = useStore()
  if (!game.market) return <Empty title="No prices for this game">This slate has no market data attached.</Empty>

  const books = game.market.books
  const bestSpreadHome = Math.max(...books.map((b) => b.spread.home.line))
  const bestSpreadAway = Math.max(...books.map((b) => b.spread.away.line))
  const bestMlHome = Math.max(...books.map((b) => b.moneyline.home))
  const bestMlAway = Math.max(...books.map((b) => b.moneyline.away))

  const playFor = (bookKey, type, side) =>
    game.allPlays.find((p) => p.bookKey === bookKey && p.type === type && p.side === side)

  return (
    <div style={{ display: 'grid', gap: 'var(--s4)' }}>
      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Every posted price</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Odds comparison</h2>
          </div>
          {game.market.simulated && <Badge tone="quiet">Simulated prices</Badge>}
          {game.market.source === 'nflverse' && <Badge tone="quiet">Posted line · nflverse, refreshed daily</Badge>}
        </div>
        <div className="tbl-scroll">
          <table className="tbl responsive">
            <thead>
              <tr>
                <th>Book</th>
                <th>{game.away} spread</th>
                <th>{game.home} spread</th>
                <th>Total</th>
                <th>{game.away} ML</th>
                <th>{game.home} ML</th>
                <th>Hold</th>
              </tr>
            </thead>
            <tbody>
              {books.map((b) => (
                <tr key={b.key}>
                  <td>
                    <span className="row gap-2">
                      {b.name}
                      {b.sharp && <Badge tone="chalk">Sharp</Badge>}
                    </span>
                  </td>
                  <td className="num" data-label={`${game.away} spread`}>
                    <Cell best={b.spread.away.line === bestSpreadAway}>
                      {fmtSpread(b.spread.away.line)} <span className="dim">{fmtOdds(b.spread.away.price)}</span>
                    </Cell>
                  </td>
                  <td className="num" data-label={`${game.home} spread`}>
                    <Cell best={b.spread.home.line === bestSpreadHome}>
                      {fmtSpread(b.spread.home.line)} <span className="dim">{fmtOdds(b.spread.home.price)}</span>
                    </Cell>
                  </td>
                  <td className="num" data-label="Total">
                    {b.total
                      ? <span>{b.total.line} <span className="dim">o{fmtOdds(b.total.over)}/u{fmtOdds(b.total.under)}</span></span>
                      : <span className="dim">not posted</span>}
                  </td>
                  <td className="num" data-label={`${game.away} ML`}><Cell best={b.moneyline.away === bestMlAway}>{fmtOdds(b.moneyline.away)}</Cell></td>
                  <td className="num" data-label={`${game.home} ML`}><Cell best={b.moneyline.home === bestMlHome}>{fmtOdds(b.moneyline.home)}</Cell></td>
                  <td className="num dim" data-label="Hold">{holdOf(b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Best number, every market</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Model verdict</h2>
          </div>
        </div>
        <div className="tbl-scroll">
          <table className="tbl responsive">
            <thead>
              <tr>
                <th>Play</th><th>Price</th><th>Book</th><th>Model</th><th>No-vig</th><th>EV</th><th>¼ Kelly</th><th />
              </tr>
            </thead>
            <tbody>
              {game.plays.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="row gap-2">
                      {p.label}
                      {p.qualified && <Badge tone="edge">Play</Badge>}
                    </span>
                  </td>
                  <td className="num market" data-label="Price">{fmtOdds(p.price)}</td>
                  <td className="dim" data-label="Book">{p.book}</td>
                  <td className="num" data-label="Model">{fmtPct(p.modelProb)}</td>
                  <td className="num dim" data-label="No-vig">{fmtPct(p.marketProb)}</td>
                  <td className={`num ${p.ev > 0 ? 'pos' : 'neg'}`} data-label="EV">{p.ev > 0 ? '+' : ''}{(p.ev * 100).toFixed(1)}%</td>
                  <td className="num dim" data-label="¼ Kelly">{p.ev > 0 ? fmtMoney(p.stake) : '—'}</td>
                  <td className="action">
                    <button className="btn" onClick={() => dispatch({ type: 'addLeg', leg: toSlipLeg(p) })}>
                      Add
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

/**
 * Game-day conditions on the Overview: the kickoff forecast (the slate's
 * shared one — the Model tab fetches its own) and how many players each
 * side has ruled Out or Doubtful on this week's official report.
 */
function Conditions({ game, data }) {
  const roof = stadiumFor(game.home)?.roof ?? null
  const row = game.neutral ? null : weatherRow({ roof, weather: game.forecast, loading: false, error: null })
  const covers = reportCoversSlate(injuryReport, data)
  const counts = covers
    ? [game.away, game.home].map((t) => {
        const list = injuryReport.teams?.[t] ?? []
        const out = list.filter((p) => p.status === 'Out').length
        const doubtful = list.filter((p) => p.status === 'Doubtful').length
        const q = list.filter((p) => p.status === 'Questionable').length
        return `${t}: ${out} out, ${doubtful} doubtful, ${q} questionable`
      })
    : null
  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <div className="eyebrow">Game-day conditions</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>{row ? row[1] : roof === 'dome' ? 'Dome' : 'No forecast yet'}</h2>
        </div>
      </div>
      <div style={{ padding: 'var(--s4)', fontSize: 12, lineHeight: 1.6 }} className="dim">
        <p style={{ margin: 0 }}>
          {row ? row[2] : roof === 'dome' ? 'Climate-controlled — weather is not a factor.' : 'Open-Meteo forecasts reach about 16 days out; this kickoff has none on file yet.'}
        </p>
        <p style={{ margin: 'var(--s2) 0 0' }}>
          {counts
            ? <>Official injury report, week {injuryReport.week}: {counts.join(' · ')}. Practice participation and ESPN&apos;s live designations are on the Injuries tab.</>
            : <>This week&apos;s official injury report is not on file yet — the Injuries tab shows ESPN&apos;s live designations.</>}
        </p>
      </div>
    </section>
  )
}

const Cell = ({ best, children }) => (best ? <span className="best-price">{children}</span> : <span>{children}</span>)

function holdOf(book) {
  const p = (a) => (a > 0 ? 100 / (a + 100) : Math.abs(a) / (Math.abs(a) + 100))
  if (book.spread.home.price == null || book.spread.away.price == null) return '—'
  return `${((p(book.spread.home.price) + p(book.spread.away.price) - 1) * 100).toFixed(1)}%`
}

/* ---------------- Model ---------------- */

function ModelTab({ game, data }) {
  const proj = game.projection
  const { settings } = useStore()
  const { weather, loading: weatherLoading, error: weatherError, roof } = useGameWeather(game)
  if (!proj) return <Empty title="No projection">This game has teams the rating file does not cover.</Empty>

  const hr = data.ratings[game.home]
  const ar = data.ratings[game.away]
  const travelMiles = travelMilesFor(game.away, game.home, { neutral: game.neutral })

  const rows = [
    ['Home rating', hr.elo.toFixed(0), `${fmtSigned(hr.pointsVsAverage)} pts vs average`],
    ['Away rating', ar.elo.toFixed(0), `${fmtSigned(ar.pointsVsAverage)} pts vs average`],
    ['Rating gap', fmtSigned((hr.elo - ar.elo) / settings.eloPerPoint), `${settings.eloPerPoint} Elo = 1 point`],
    ['Home field', fmtSigned(proj.hfa), game.neutral ? 'Neutral site' : 'Applied to the home side'],
    [
      'Rest', fmtSigned(proj.rest, 2),
      proj.homeRestDays != null && proj.awayRestDays != null
        ? `${game.home} ${proj.homeRestDays}d · ${game.away} ${proj.awayRestDays}d since their last game`
        : `${settings.restPointsPerDay} pts per day of extra rest`
    ],
    travelMiles != null && [
      'Travel', `${travelMiles} mi`, `${game.away} flying in to face ${game.home} at home — not factored into the number above, shown for context`
    ],
    weatherRow({ roof, weather, loading: weatherLoading, error: weatherError }),
    (proj.qbOut?.home || proj.qbOut?.away) && [
      'Quarterback change',
      fmtSigned((proj.qbOut.away?.points ?? 0) - (proj.qbOut.home?.points ?? 0)),
      [['home', game.home], ['away', game.away]]
        .filter(([side]) => proj.qbOut[side])
        .map(([side, abbr]) => {
          const c = proj.qbOut[side]
          return `${abbr}: ${c.name} → ${c.backup ?? 'unknown backup'}, ${c.points} pts${c.basis === 'flat' ? ' (no rating for him; flat estimate)' : ''}`
        })
        .join(' · ') + ' — sized by both quarterbacks\' expected points added per play, scaled by a factor fitted on every QB change since 2010'
    ],
    proj.divisional && [
      'Division game',
      `${fmtSigned(proj.divisional.marginShift, 2)} / ${fmtSigned(proj.divisional.totalShift, 2)}`,
      `Margin / total shift from divisional history, measured against closing lines and capped — see the Divisional History tab`
    ],
    proj.weather && [
      'Roof and wind',
      fmtSigned(proj.weather.totalShift, 1),
      `On the total: ${proj.weather.parts.map((p) => `${p.label} ${fmtSigned(p.points, 1)}`).join(' · ')} — measured on every game since 2008`
    ],
    proj.shrunk && ['Preseason shrink', `×${(1 - settings.preseasonShrink).toFixed(2)}`, 'Starters play limited snaps'],
    ['Projected margin', fmtSigned(proj.margin), `${game.home} perspective`],
    ['Projected total', proj.total.toFixed(1), 'Blended scoring rates, regressed to league mean'],
    ['Win probability', fmtPct(proj.homeWinProb), `Normal margin, σ = ${settings.marginSigma}`]
  ].filter(Boolean)

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <div className="eyebrow">Every input, shown</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>How this number was built</h2>
        </div>
        <a className="btn ghost" href={href('model')}>Tune the model</a>
      </div>
      <div className="tbl-scroll">
        <table className="tbl">
          <thead><tr><th>Input</th><th>Value</th><th style={{ textAlign: 'left' }} className="hide-sm">Notes</th></tr></thead>
          <tbody>
            {rows.map(([label, value, note]) => (
              <tr key={label}>
                <td>{label}</td>
                {/* Long values (the weather line) wrap rather than widen the page on a phone. */}
                <td className="num" style={{ whiteSpace: 'normal' }}>{value}</td>
                <td className="dim hide-sm" style={{ textAlign: 'left', whiteSpace: 'normal' }}>{note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ModelAgreementPanel game={game} />
      <SimulationPanel game={game} />
      <FirstHalfPanel game={game} />
      <ConfidenceNote game={game} />
    </section>
  )
}

/**
 * Real Monte Carlo output (simulation.js) — thousands of simulated games
 * from the same team totals the headline projection already uses, shown as
 * a distribution rather than compressed back down to one number.
 */
function SimulationPanel({ game }) {
  const sim = game.simulation
  if (!sim) return null

  const home = getTeam(game.home)
  const away = getTeam(game.away)
  const gap = sim.analyticalWinProb != null ? Math.abs(sim.homeWinProb - sim.analyticalWinProb) : null

  return (
    <div style={{ marginTop: 'var(--s4)', paddingTop: 'var(--s4)', borderTop: '1px solid var(--line)' }}>
      <div className="eyebrow" style={{ marginBottom: 'var(--s3)' }}>
        {sim.iterations.toLocaleString()} simulated games — real distribution, not one number
      </div>
      <div className="row gap-4" style={{ flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 220px', minWidth: 200 }}>
          <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
            Margin ({home.abbr} perspective) — median {fmtSigned(sim.margin.median)}, middle 50% {fmtSigned(sim.margin.p25)} to {fmtSigned(sim.margin.p75)}
          </div>
          <Histogram bins={sim.margin.histogram} markValue={0} markLabel="Pick'em" color={home.primary} />
        </div>
        <div style={{ flex: '1 1 220px', minWidth: 200 }}>
          <div className="dim" style={{ fontSize: 11, marginBottom: 4 }}>
            Total — median {sim.total.median}, middle 50% {sim.total.p25} to {sim.total.p75}
          </div>
          <Histogram bins={sim.total.histogram} color="var(--gold)" />
        </div>
      </div>
      <p className="dim" style={{ fontSize: 11, margin: 'var(--s3) 0 0' }}>
        Simulated win probability {fmtPct(sim.homeWinProb)} for {home.abbr} ({away.abbr} {fmtPct(sim.awayWinProb)}
        {sim.pushProb > 0.005 ? `, ${fmtPct(sim.pushProb)} push` : ''}).
        {gap != null && (
          gap >= 0.02
            ? ` The closed-form formula says ${fmtPct(sim.analyticalWinProb)} — a ${Math.round(gap * 100)}-point gap worth noting.`
            : ` Matches the closed-form formula (${fmtPct(sim.analyticalWinProb)}) closely.`
        )}
      </p>
    </div>
  )
}

/** A plain statement of how much to trust this projection, and why — see confidence.js. */
function ConfidenceNote({ game }) {
  const c = game.confidence
  if (!c) return null
  const toneFor = { high: 'edge', medium: 'chalk', low: 'live' }[c.level]
  const label = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' }[c.level]

  return (
    <div style={{ marginTop: 'var(--s4)', paddingTop: 'var(--s4)', borderTop: '1px solid var(--line)' }}>
      <div className="row gap-3" style={{ alignItems: 'center', marginBottom: 'var(--s2)' }}>
        <Badge tone={toneFor}>{label}</Badge>
        <span className="dim" style={{ fontSize: 11 }}>in this projection</span>
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 11 }} className="dim">
        {c.factors.map((f) => <li key={f} style={{ marginBottom: 2 }}>{f}</li>)}
      </ul>
    </div>
  )
}

/**
 * Two genuinely independent projections, side by side — the power-rating
 * model above (built from who-beat-whom-by-how-much) and a second model
 * built entirely from real per-play EPA (epaModel.js), which never looks
 * at a result's margin at all. Omitted for preseason, where there is no
 * real-season EPA data to build the second model from at all.
 */
function ModelAgreementPanel({ game }) {
  const agreement = game.modelAgreement
  if (!agreement) {
    return (
      <p className="dim" style={{ fontSize: 12, margin: 'var(--s3) 0 0', maxWidth: '70ch' }}>
        {game.preseason
          ? 'No second opinion yet — the EPA model needs real regular-season play-by-play, which preseason games do not have.'
          : "No second opinion yet — at least one team hasn't played enough real games this season or last for the EPA model to read."}
      </p>
    )
  }

  const toneFor = { high: 'edge', medium: 'chalk', low: 'live' }[agreement.agreement]
  const label = { high: 'Models agree', medium: 'Models lean the same way', low: 'Models disagree' }[agreement.agreement]

  return (
    <div style={{ marginTop: 'var(--s4)', paddingTop: 'var(--s4)', borderTop: '1px solid var(--line)' }}>
      <div className="row spread-between gap-3" style={{ marginBottom: 'var(--s3)' }}>
        <div className="eyebrow">Second opinion — real per-play EPA, not win/loss margins</div>
        <Badge tone={toneFor}>{label}</Badge>
      </div>
      <div className="tbl-scroll">
        <table className="tbl">
          <thead><tr><th>Model</th><th>Margin</th><th>Win prob.</th></tr></thead>
          <tbody>
            <tr>
              <td>Power rating (Elo)</td>
              <td className="num">{fmtSigned(agreement.models.elo.margin)}</td>
              <td className="num">{fmtPct(agreement.models.elo.homeWinProb)}</td>
            </tr>
            <tr>
              <td>Real EPA/play</td>
              <td className="num">{fmtSigned(agreement.models.epa.margin)}</td>
              <td className="num">{fmtPct(agreement.models.epa.homeWinProb)}</td>
            </tr>
            <tr style={{ fontWeight: 600 }}>
              <td>Consensus</td>
              <td className="num">{fmtSigned(agreement.consensusMargin)}</td>
              <td className="num">{fmtPct(agreement.consensusWinProb)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="dim" style={{ fontSize: 11, margin: 'var(--s2) 0 0' }}>
        {agreement.disagreementPoints.toFixed(1)} points apart. The two models share almost no inputs — agreement here
        is a real signal, not a tuned ensemble, and disagreement is shown rather than averaged away.
      </p>
    </div>
  )
}

/**
 * Weather row for the model-inputs table — real conditions from
 * weatherProvider.js, never a guess. A dome gets a one-line explanation
 * instead of a row that would otherwise just be empty space; an unreachable
 * forecast says so rather than silently vanishing.
 */
function weatherRow({ roof, weather, loading, error }) {
  if (roof === 'dome') {
    return ['Weather', 'Dome', 'Climate-controlled — not a factor in this game']
  }
  if (loading) return ['Weather', '…', 'Fetching the forecast']
  if (error) return ['Weather', '—', `Forecast unavailable (${error})`]
  if (!weather) return false
  const parts = []
  if (weather.tempF != null) parts.push(`${Math.round(weather.tempF)}°F`)
  if (weather.windMph != null) parts.push(`${Math.round(weather.windMph)} mph wind`)
  // Gusts only when they say something the sustained wind doesn't.
  const gust = weather.maxGustMph ?? weather.gustMph
  if (gust != null && weather.windMph != null && gust >= weather.windMph + 8) parts.push(`gusts to ${Math.round(gust)}`)
  if (weather.precipProbability != null) parts.push(`${Math.round(weather.precipProbability)}% precip`)
  if (weather.snowIn >= 0.1) parts.push(`${weather.snowIn.toFixed(1)}" snow`)
  else if (weather.precipIn >= 0.01) parts.push(`${weather.precipIn.toFixed(2)}" rain`)
  const headline = weather.condition
    ? `${weather.condition}${parts.length ? ', ' + parts.join(' · ') : ''}`
    : parts.join(' · ') || '—'
  const note = roof === 'retractable'
    ? "Forecast for kickoff — this venue's roof may close in bad weather, which would remove this as a factor"
    : "Forecast for kickoff, from Open-Meteo; gusts and rain/snow totals cover the game's first four hours"
  return ['Weather', headline, weather.source === 'open-meteo-daily' ? `${note} (the daily forecast; a live one could not be fetched)` : note]
}

/* ---------------- Live box score ---------------- */

/**
 * Real in-game numbers, pulled per game rather than for the whole slate.
 *
 * Everything here degrades: if the feed is bundled, unreachable, or simply
 * has not filled a section in yet, that block is omitted rather than shown
 * empty or faked.
 */
function StatsTab({ game, data, gameSummary }) {
  // Fetched once by the parent GameView (the live win probability header
  // needs the same situation data), passed down rather than re-fetched.
  const { loading, summary, error } = gameSummary
  const home = getTeam(game.home)
  const away = getTeam(game.away)

  // Hooks must run in the same order on every render, so these run before
  // any of the early returns below even though they have nothing to do
  // until a summary has actually loaded — otherwise React sees a different
  // number of hooks on the render where the box score first arrives.
  const teamStatsRaw = summary?.teamStats ?? null
  // The feed lists boxscore teams in its own order; the rest of this app
  // always reads away-then-home, so flip when they disagree.
  const oriented = useMemo(() => {
    if (!teamStatsRaw) return null
    if (teamStatsRaw.teams[0] === game.away) return teamStatsRaw
    return {
      teams: [teamStatsRaw.teams[1], teamStatsRaw.teams[0]],
      rows: teamStatsRaw.rows.map((r) => ({ ...r, values: [r.values[1], r.values[0]] }))
    }
  }, [teamStatsRaw, game.away])
  const statGroups = useMemo(() => groupTeamStats(oriented), [oriented])

  if (data.source !== 'espn') {
    return (
      <Empty title="Box scores need the live feed">
        This build is showing the bundled slate, which carries final scores but no
        play-level statistics. Live scores are on by default — if you are seeing this,
        the feed fell back, and the banner on the Scores page says why.
      </Empty>
    )
  }
  if (loading && !summary) {
    return <Empty title="Loading the box score">Pulling stats from the live feed.</Empty>
  }
  if (error) {
    return (
      <Empty title="Box score unavailable">
        {error}. Scores above are still current; only the detailed statistics failed
        to load.
      </Empty>
    )
  }
  if (!summary) return <Empty title="No stats posted yet">Nothing has been recorded for this game.</Empty>

  const { situation, linescores, lastPlay, leaders } = summary

  return (
    <div style={{ display: 'grid', gap: 'var(--s4)' }}>
      {game.status === 'live' && situation && (
        <section className="panel" style={{ borderColor: situation.isRedZone ? 'rgba(255,90,71,0.45)' : 'var(--line)' }}>
          <div className="panel-head">
            <div className="row gap-2">
              <span className="live-dot" />
              <span className="eyebrow">Live situation</span>
            </div>
            {situation.isRedZone && <Badge tone="live">Red zone</Badge>}
          </div>
          <div style={{ padding: 'var(--s4)' }}>
            <div className="row gap-4" style={{ flexWrap: 'wrap', marginBottom: 'var(--s2)' }}>
              {situation.possession && (
                <div className="row gap-2">
                  <TeamMark abbr={situation.possession} size={22} />
                  <span className="team-name">{situation.possession} ball</span>
                </div>
              )}
            </div>

            <FieldGraphic situation={situation} home={game.home} away={game.away} lastPlay={lastPlay} />

            {lastPlay && (
              <p className="dim" style={{ fontSize: 12, marginBottom: 0, marginTop: 'var(--s3)' }}>
                {lastPlay}
              </p>
            )}
          </div>
        </section>
      )}

      {linescores && (
        <section className="panel">
          <div className="panel-head"><h2 style={{ fontSize: 'var(--t-base)' }}>Scoring by quarter</h2></div>
          <div className="tbl-scroll">
            <table className="tbl linescore">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Team</th>
                  {linescores[0].periods.map((_, i) => (
                    <th key={i}>{i < 4 ? `Q${i + 1}` : `OT${i - 3}`}</th>
                  ))}
                  <th>T</th>
                </tr>
              </thead>
              <tbody>
                {linescores.map((r) => (
                  <tr key={r.abbr}>
                    <td style={{ textAlign: 'left' }}>
                      <span className="row gap-2">
                        <TeamMark abbr={r.abbr} size={18} />
                        <span className="team-name">{r.abbr}</span>
                      </span>
                    </td>
                    {r.periods.map((p, i) => <td className="num" key={i}>{p}</td>)}
                    <td className="num" style={{ fontWeight: 700 }}>{r.total}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {statGroups.length > 0 && (
        <section className="panel">
          <div className="cmp-teams">
            <span className="row gap-2">
              <TeamMark abbr={away.abbr} size={20} />
              <span className="team-name">{away.abbr}</span>
            </span>
            <span className="eyebrow">Team stats</span>
            <span className="row gap-2" style={{ justifyContent: 'flex-end' }}>
              <span className="team-name">{home.abbr}</span>
              <TeamMark abbr={home.abbr} size={20} />
            </span>
          </div>

          {statGroups.map((group) => (
            <div className="cmp-group" key={group.title}>
              <div className="cmp-head">
                <span className="eyebrow">{group.title}</span>
              </div>
              {group.rows.map((row) => (
                <div className="cmp-row" key={row.name}>
                  <div className="cmp-line">
                    <span className={`cmp-val away${row.leader === 0 ? ' lead' : ''}`}>
                      {row.values[0]}
                    </span>
                    <span className="cmp-label">
                      {row.label}
                      {row.lowerBetter && <span className="lower-hint"> ↓</span>}
                    </span>
                    <span className={`cmp-val home${row.leader === 1 ? ' lead' : ''}`}>
                      {row.values[1]}
                    </span>
                  </div>
                  {row.share ? (
                    <div className={`cmp-bar${row.lowerBetter ? ' inverse' : ''}`}>
                      <span style={{ width: `${row.share[0]}%`, background: readable(away.primary) }} />
                      <span style={{ width: `${row.share[1]}%`, background: readable(home.primary) }} />
                    </div>
                  ) : (
                    <div className="cmp-bar empty" />
                  )}
                </div>
              ))}
            </div>
          ))}
        </section>
      )}

      {leaders && (
        <section className="panel">
          <div className="panel-head"><h2 style={{ fontSize: 'var(--t-base)' }}>Leaders</h2></div>
          <div className="tbl-scroll">
            <table className="tbl">
              <thead>
                <tr>
                  <th style={{ textAlign: 'left' }}>Category</th>
                  <th style={{ textAlign: 'left' }}>Player</th>
                  <th style={{ textAlign: 'left' }}>Line</th>
                </tr>
              </thead>
              <tbody>
                {leaders.map((l, i) => (
                  <tr key={i}>
                    <td style={{ textAlign: 'left' }} className="dim">{l.category}</td>
                    <td style={{ textAlign: 'left' }}>
                      <span className="row gap-2">
                        <TeamMark abbr={l.team} size={16} />
                        <span className="team-name">{l.athlete}</span>
                      </span>
                    </td>
                    <td style={{ textAlign: 'left' }} className="mono dim">{l.line}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}
