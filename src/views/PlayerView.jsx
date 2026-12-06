import { useEffect, useMemo, useState } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Empty } from '../components/Controls.jsx'
import { IconBack } from '../components/Icons.jsx'
import { WatchButton } from '../components/Watch.jsx'
import { getTeam, TEAMS } from '../data/teams.js'
import { href } from '../lib/router.js'
import PropResearch from '../components/PropResearch.jsx'
import { fmtAge } from '../lib/format.js'
import {
  loadPlayerIndex, loadTeamPlayers, playerSplits, versusOpponent, positionGroup, COLUMNS, LOG_COLUMNS
} from '../lib/playerDatabase.js'

/**
 * One player's page: season totals and rates, last 5/10/15, home/away,
 * versus any opponent, and every game — this season and last, labelled.
 */
export default function PlayerView({ id, data }) {
  const [state, setState] = useState({ status: 'loading', player: null, index: null, file: null, error: null })

  useEffect(() => {
    let alive = true
    setState({ status: 'loading', player: null, index: null, file: null, error: null })
    loadPlayerIndex()
      .then(async (index) => {
        const entry = index.players.find((p) => p.id === id)
        if (!entry) return { index, player: null, file: null }
        const file = await loadTeamPlayers(entry.t)
        return { index, player: file.players[id] ?? null, file }
      })
      .then((r) => alive && setState({ status: 'ready', ...r, error: null }))
      .catch((err) => alive && setState({ status: 'error', player: null, index: null, file: null, error: err.message }))
    return () => { alive = false }
  }, [id])

  const player = state.player
  const season = state.index?.season
  const group = player ? positionGroup(player.position) : null
  const nextGame = useMemo(() => {
    if (!player) return null
    const now = Date.now()
    return (data.games ?? []).filter((g) => (g.home === player.team || g.away === player.team) && g.status !== 'final' && new Date(g.kickoff).getTime() > now - 4 * 3600e3)
      .sort((a, b) => new Date(a.kickoff) - new Date(b.kickoff))[0] ?? null
  }, [player, data.games])
  const nextOpp = nextGame ? (nextGame.home === player.team ? nextGame.away : nextGame.home) : null
  const [opponent, setOpponent] = useState(null)
  const [showPrior, setShowPrior] = useState(false)
  const opp = opponent ?? nextOpp ?? player?.games.at(-1)?.o ?? null

  if (state.status === 'loading') return <div className="page"><p className="dim">Loading player…</p></div>
  if (state.status === 'error') return <div className="page"><Empty title="Could not load the player database">{state.error}</Empty></div>
  if (!player) return <div className="page"><Empty title="No such player">This player is not in the {season ?? ''} or {season ? season - 1 : ''} regular-season records.</Empty></div>

  const team = getTeam(player.team)
  const splits = playerSplits(player, season)
  const cols = COLUMNS[group]
  const vs = opp ? versusOpponent(player, opp) : null
  const allGames = [...player.games].sort((a, b) => b.s - a.s || b.w - a.w)
  const lastGame = allGames[0]
  const priorCount = allGames.filter((g) => g.s !== season).length
  // This season by default; last season one tap away (it doubles a phone's scroll).
  const log = showPrior || !allGames.some((g) => g.s === season) ? allGames : allGames.filter((g) => g.s === season)

  return (
    <div className="page" style={{ display: 'grid', gap: 'var(--s5)' }}>
      <div className="row gap-3" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <a className="btn ghost" href={href(`team/${player.team}`)}>
          <IconBack width={14} height={14} /> {team.name}
        </a>
        <WatchButton player={{ id, name: player.name, team: player.team }} />
      </div>

      <header className="panel" style={{ padding: 'var(--s5)' }}>
        <div className="row gap-4" style={{ flexWrap: 'wrap' }}>
          <TeamMark abbr={player.team} size={48} />
          <div style={{ minWidth: 0 }}>
            <div className="eyebrow">{team.full} · {player.position}</div>
            <h1 style={{ fontSize: 'var(--t-2xl)', margin: '4px 0' }}>{player.name}</h1>
            <div className="dim" style={{ fontSize: 12 }}>
              Last game: {lastGame.s} week {lastGame.w} {lastGame.h ? 'vs' : '@'} {lastGame.o}
              {nextOpp && <> · Next: {nextGame.home === player.team ? 'vs' : '@'} {nextOpp}</>}
            </div>
          </div>
        </div>
      </header>

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Regular season · per game unless marked</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Season and recent form</h2>
          </div>
        </div>
        <SplitTable rows={splits} cols={cols} />
      </section>

      <PropResearch player={player} season={season} group={group} nextGame={nextGame} nextOpp={nextOpp} />

      <section className="panel">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
          <div>
            <div className="eyebrow">{season - 1} and {season} regular seasons</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Against one opponent</h2>
          </div>
          <div className="field" style={{ minWidth: 0 }}>
            <select value={opp ?? ''} onChange={(e) => setOpponent(e.target.value)} style={{ maxWidth: '100%' }}>
              {Object.keys(TEAMS).filter((t) => t !== player.team).sort().map((t) => (
                <option key={t} value={t}>{t}{t === nextOpp ? ' (next)' : ''}</option>
              ))}
            </select>
          </div>
        </div>
        {vs && vs.games > 0
          ? <SplitTable rows={[vs]} cols={cols} />
          : <p className="dim" style={{ padding: 'var(--s4)', margin: 0 }}>No regular-season games against {opp} in {season - 1} or {season}.</p>}
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Newest first · {log.length} games{log.length < allGames.length ? `, ${season} only` : ''}</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Game log</h2>
          </div>
        </div>
        <div className="tbl-scroll">
          <table className="tbl responsive compact">
            <thead>
              <tr><th style={{ textAlign: 'left' }}>Game</th>{LOG_COLUMNS[group].map(([label]) => <th key={label}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {log.map((g) => (
                <tr key={`${g.s}-${g.w}`}>
                  <td style={{ textAlign: 'left' }} data-label="Game">
                    <span style={{ minWidth: 0, flex: '1 1 auto' }}>
                      <span className="mono">{g.s} wk {g.w}</span> <span className="dim">{g.h ? 'vs' : '@'} {g.o}{g.t !== player.team ? ` (for ${g.t})` : ''}</span>
                    </span>
                  </td>
                  {LOG_COLUMNS[group].map(([label, fn]) => <td key={label} className="num" data-label={label}>{fn(g)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {priorCount > 0 && allGames.some((g) => g.s === season) && (
          <div style={{ padding: 'var(--s3) var(--s4)' }}>
            <button className="btn ghost" onClick={() => setShowPrior((v) => !v)}>
              {showPrior ? `Show ${season} only` : `Also show ${season - 1} (${priorCount} games)`}
            </button>
          </div>
        )}
      </section>

      <p className="dim" style={{ fontSize: 11, margin: 0, maxWidth: '90ch' }}>
        Official box-score stats from nflverse (regular season only; postseason games are not included). Snap share from
        Pro Football Reference; pressures are PFR&apos;s charting; red-zone and goal-line touches are counted from
        play-by-play (snaps inside the 20 and the 5). Target share and air-yards share are per game, averaged. aDOT is
        air yards per target. Route participation is not published for {season}, so it is not shown. Updated{' '}
        {state.index.generatedAt ? fmtAge(state.index.generatedAt) : '—'}.
      </p>
    </div>
  )
}

function SplitTable({ rows, cols }) {
  return (
    <div className="tbl-scroll">
      <table className="tbl responsive compact">
        <thead>
          <tr>
            <th style={{ textAlign: 'left' }}>Games</th>
            <th>G</th>
            {cols.map((c) => <th key={c.label}>{c.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <td style={{ textAlign: 'left' }} data-label="Games">
                <span style={{ minWidth: 0, flex: '1 1 auto' }}><strong>{r.label}</strong> <span className="dim">{r.coverage}</span></span>
              </td>
              <td className="num" data-label="G">{r.games}</td>
              {cols.map((c) => <td key={c.label} className="num" data-label={c.label}>{c.from(r)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
