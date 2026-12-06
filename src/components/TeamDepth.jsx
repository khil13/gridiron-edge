import { useEffect, useState } from 'react'
import { Badge, Segmented } from './Controls.jsx'
import { fetchLeagueNews, teamArticles, useDepthChart } from '../lib/teamInfo.js'
import { loadTeamPlayers, summarize } from '../lib/playerDatabase.js'
import { reportCoversSlate } from '../lib/injuries.js'
import { getTeam } from '../data/teams.js'
import { fmtAge } from '../lib/format.js'
import { href } from '../lib/router.js'
import injuryReport from '../data/generated/injury-report.json'

const SIDE_LABEL = { offense: 'Offense', defense: 'Defense', special: 'Special teams' }
const STATUS_TONE = { Out: 'live', Doubtful: 'live', Questionable: 'chalk' }
const pct = (v) => (v == null ? null : `${Math.round(v * 100)}%`)

/**
 * The team's current depth chart (ESPN's, via nflverse's daily snapshot),
 * each player with his snap share this season and last game where the
 * player database has him, and his game status when this week's official
 * injury report lists him.
 */
export function DepthChartPanel({ abbr, data }) {
  const { team, file, error } = useDepthChart(abbr)
  const [side, setSide] = useState('offense')
  const [players, setPlayers] = useState(null)
  useEffect(() => { loadTeamPlayers(abbr).then(setPlayers).catch(() => setPlayers(null)) }, [abbr])

  if (error) return null
  if (!file) return <p className="dim" style={{ fontSize: 12 }}>Loading depth chart…</p>
  if (!team?.groups?.length) return null

  const covers = reportCoversSlate(injuryReport, data ?? {})
  const statusOf = (name) => (covers ? (injuryReport.teams?.[abbr] ?? []).find((p) => p.name === name)?.status ?? null : null)
  const season = players?.season
  const snapsOf = (id) => {
    const p = id ? players?.players?.[id] : null
    if (!p) return null
    const games = p.games.filter((g) => g.s === season && g.t === abbr)
    if (!games.length) return null
    const s = summarize(games)
    return { season: s.rates.snapPct, last: games.at(-1)?.snp ?? null, week: games.at(-1)?.w }
  }
  const groups = team.groups.filter((g) => g.side === side)
  const sides = ['offense', 'defense', 'special'].filter((s) => team.groups.some((g) => g.side === s))
  const depth = Math.min(3, Math.max(...groups.flatMap((g) => g.slots.map((s) => s.players.length))))

  return (
    <section className="panel" style={{ marginBottom: 'var(--s6)' }}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div>
          <div className="eyebrow">ESPN depth chart · as of {team.asOf ? fmtAge(team.asOf) : '—'}{team.coach ? ` · Head coach ${team.coach}` : ''}</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Depth chart</h2>
        </div>
        <Segmented label="Unit" value={side} onChange={setSide} options={sides.map((s) => ({ value: s, label: SIDE_LABEL[s] }))} />
      </div>
      {groups.map((g) => (
        <div key={g.name} className="tbl-scroll">
          {groups.length > 1 && <div className="eyebrow" style={{ padding: 'var(--s2) var(--s4) 0' }}>{g.name}</div>}
          <table className="tbl responsive compact">
            <thead>
              <tr>
                <th style={{ textAlign: 'left' }}>Pos{groups.length === 1 ? ` · ${g.name}` : ''}</th>
                {Array.from({ length: depth }, (_, i) => <th key={i} style={{ textAlign: 'left' }}>{['Starter', '2nd', '3rd'][i]}</th>)}
              </tr>
            </thead>
            <tbody>
              {g.slots.map((s, i) => (
                <tr key={`${s.pos}${i}`}>
                  <td style={{ textAlign: 'left' }} className="mono" data-label="Pos">{s.pos}</td>
                  {Array.from({ length: depth }, (_, k) => {
                    const p = s.players[k]
                    const snaps = p ? snapsOf(p.id) : null
                    const status = p ? statusOf(p.name) : null
                    return (
                      <td key={k} style={{ textAlign: 'left' }} data-label={['Starter', '2nd', '3rd'][k]}>
                        {p ? (
                          <span style={{ minWidth: 0, flex: '1 1 auto', whiteSpace: 'normal' }}>
                            {players?.players?.[p.id]
                              ? <a href={href(`player/${p.id}`)} style={{ color: k === 0 ? 'var(--bone)' : 'var(--bone-dim)' }}>{p.name}</a>
                              : <span style={{ color: k === 0 ? 'var(--bone)' : 'var(--bone-dim)' }}>{p.name}</span>}
                            {status && <> <Badge tone={STATUS_TONE[status] ?? 'quiet'}>{status}</Badge></>}
                            {snaps?.season != null && (
                              <span className="dim mono" style={{ fontSize: 10 }}> {pct(snaps.season)} snaps{snaps.last != null ? ` · wk ${snaps.week} ${pct(snaps.last)}` : ''}</span>
                            )}
                          </span>
                        ) : <span className="dim">—</span>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      <p className="dim" style={{ fontSize: 11, margin: 0, padding: 'var(--s3) var(--s4) var(--s4)', maxWidth: '90ch' }}>
        ESPN&apos;s depth chart, snapshotted daily by nflverse — teams update it on their own schedule, so it can lag a
        lineup change. Snap shares are this season&apos;s average and the latest game, from nflverse snap counts, for
        players with stats (offensive linemen have none in the player database).
        {covers ? ` Game statuses are from the week ${injuryReport.week} official injury report.` : ''}
      </p>
    </section>
  )
}

/** Recent ESPN stories about this team (live; league-wide pieces left out). */
export function TeamNews({ abbr }) {
  const [state, setState] = useState({ loading: true, items: [], error: null })
  useEffect(() => {
    let alive = true
    fetchLeagueNews()
      .then((articles) => alive && setState({ loading: false, items: teamArticles(articles, getTeam(abbr).full), error: null }))
      .catch((e) => alive && setState({ loading: false, items: [], error: e.message }))
    return () => { alive = false }
  }, [abbr])
  return (
    <section className="panel" style={{ marginBottom: 'var(--s6)' }}>
      <div className="panel-head">
        <div>
          <div className="eyebrow">ESPN · live</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>News</h2>
        </div>
      </div>
      <div style={{ padding: '0 var(--s4) var(--s4)' }}>
        {state.loading ? <p className="dim" style={{ fontSize: 12 }}>Loading…</p>
          : state.error ? <p className="dim" style={{ fontSize: 12 }}>ESPN news is unavailable right now ({state.error}).</p>
          : state.items.length === 0 ? <p className="dim" style={{ fontSize: 12 }}>No {getTeam(abbr).name} stories in ESPN&apos;s latest 50 NFL headlines.</p>
          : (
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--s3)' }}>
              {state.items.map((a) => (
                <li key={a.headline}>
                  {a.url ? <a href={a.url} target="_blank" rel="noreferrer" style={{ color: 'var(--bone)' }}>{a.headline}</a> : a.headline}
                  <div className="dim" style={{ fontSize: 11 }}>{a.published ? fmtAge(a.published) : ''}{a.description ? ` · ${a.description}` : ''}</div>
                </li>
              ))}
            </ul>
          )}
      </div>
    </section>
  )
}
