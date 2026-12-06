import { useEffect, useMemo, useState } from 'react'
import TeamMark from './TeamMark.jsx'
import { Segmented } from './Controls.jsx'
import { href } from '../lib/router.js'
import { loadPlayerIndex, loadTeamPlayers, summarize, positionGroup } from '../lib/playerDatabase.js'

const GROUPS = [
  { value: 'ALL', label: 'All' }, { value: 'QB', label: 'QB' }, { value: 'RB', label: 'RB' },
  { value: 'REC', label: 'WR/TE' }, { value: 'DEF', label: 'Defense' }
]

/** Search every player in the database (Teams → Players). */
export function PlayerSearch() {
  const [index, setIndex] = useState(null)
  const [error, setError] = useState(null)
  const [q, setQ] = useState('')
  const [group, setGroup] = useState('ALL')
  useEffect(() => { loadPlayerIndex().then(setIndex).catch((e) => setError(e.message)) }, [])
  const results = useMemo(() => {
    if (!index) return []
    const needle = q.trim().toLowerCase()
    return index.players
      .filter((p) => (group === 'ALL' || positionGroup(p.p) === group) && (!needle || p.n.toLowerCase().includes(needle) || p.t.toLowerCase() === needle))
      .sort((a, b) => b.g - a.g || a.n.localeCompare(b.n))
      .slice(0, 60)
  }, [index, q, group])
  if (error) return <p className="neg">Couldn&apos;t load the player database ({error}).</p>
  return (
    <section className="panel">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div>
          <div className="eyebrow">{index ? `${index.players.length} players · ${index.priorSeason} and ${index.season} regular seasons` : 'Loading…'}</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Players</h2>
        </div>
        <Segmented label="Position" value={group} onChange={setGroup} options={GROUPS} />
      </div>
      <div style={{ padding: '0 var(--s4) var(--s3)' }}>
        <div className="field">
          <input type="search" placeholder="Search by name, or a team like BUF" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: '100%' }} />
        </div>
      </div>
      <div className="tbl-scroll">
        <table className="tbl">
          <thead><tr><th style={{ textAlign: 'left' }}>Player</th><th>Pos</th><th>Team</th><th>{index?.season ?? ''} games</th></tr></thead>
          <tbody>
            {results.map((p) => (
              <tr key={p.id}>
                <td style={{ textAlign: 'left' }}><a href={href(`player/${p.id}`)} style={{ color: 'var(--bone)' }}>{p.n}</a></td>
                <td className="dim">{p.p}</td>
                <td><span className="row gap-2" style={{ justifyContent: 'flex-end' }}><TeamMark abbr={p.t} size={14} />{p.t}</span></td>
                <td className="num">{p.g}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {results.length === 60 && <p className="dim" style={{ fontSize: 11, padding: 'var(--s3) var(--s4)', margin: 0 }}>Showing the first 60 — narrow the search.</p>}
    </section>
  )
}

const keyLine = (group, s) => {
  if (group === 'QB') return `${Math.round(s.totals.py ?? 0)} pass yds · ${s.totals.ptd ?? 0} TD · ${s.totals.int ?? 0} INT`
  if (group === 'RB') return `${Math.round(s.totals.ry ?? 0)} rush yds · ${Math.round(s.totals.rey ?? 0)} rec yds · ${(s.totals.rtd ?? 0) + (s.totals.retd ?? 0)} TD`
  if (group === 'REC') return `${s.totals.rec ?? 0} rec · ${Math.round(s.totals.rey ?? 0)} yds · ${s.totals.retd ?? 0} TD`
  return `${s.rates.tackles} tkl · ${s.totals.dsk ?? 0} sacks · ${s.totals.dint ?? 0} INT`
}

/** A team's players this season, by position, each linking to their page. */
export function TeamPlayers({ abbr }) {
  const [file, setFile] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => { setFile(null); loadTeamPlayers(abbr).then(setFile).catch((e) => setError(e.message)) }, [abbr])
  if (error) return null
  if (!file) return <p className="dim" style={{ fontSize: 12 }}>Loading players…</p>
  const season = file.season
  const rows = Object.values(file.players)
    .map((p) => ({ p, group: positionGroup(p.position), s: summarize(p.games.filter((g) => g.s === season && g.t === abbr)) }))
    .filter((r) => r.s.games > 0)
  const order = ['QB', 'RB', 'REC', 'DEF']
  const weight = (r) => (r.group === 'QB' ? r.s.totals.att ?? 0 : r.group === 'RB' ? (r.s.totals.car ?? 0) + (r.s.totals.tgt ?? 0) : r.group === 'REC' ? r.s.totals.tgt ?? 0 : r.s.rates.tackles + (r.s.totals.dsk ?? 0) * 3)
  const shown = order.flatMap((g) => rows.filter((r) => r.group === g).sort((a, b) => weight(b) - weight(a)).slice(0, g === 'DEF' ? 10 : g === 'REC' ? 8 : 3))
  return (
    <section className="panel" style={{ marginBottom: 'var(--s6)' }}>
      <div className="panel-head">
        <div>
          <div className="eyebrow">{season} regular season, for this team</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Players</h2>
        </div>
        <a className="btn ghost" href={href('teams?view=players')}>Search all</a>
      </div>
      <div className="tbl-scroll">
        <table className="tbl responsive compact">
          <thead><tr><th style={{ textAlign: 'left' }}>Player</th><th>Pos</th><th>G</th><th>Season</th></tr></thead>
          <tbody>
            {shown.map(({ p, s, group }) => (
              <tr key={p.id}>
                <td style={{ textAlign: 'left' }} data-label="Player"><a href={href(`player/${p.id}`)} style={{ color: 'var(--bone)' }}>{p.name}</a></td>
                <td className="dim" data-label="Pos">{p.position}</td>
                <td className="num" data-label="G">{s.games}</td>
                <td className="num dim" data-label="Season"><span>{keyLine(group, s)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function PlayerName({ name, team, linkFor }) {
  const to = linkFor?.(name, team)
  return to ? <a href={to} style={{ color: 'inherit', textDecoration: 'underline', textDecorationColor: 'var(--edge)', textUnderlineOffset: 3 }}>{name}</a> : <span>{name}</span>
}
