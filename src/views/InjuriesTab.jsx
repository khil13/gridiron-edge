import { useEffect, useState } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Badge } from '../components/Controls.jsx'
import { PlayerName } from '../components/Players.jsx'
import { getTeam } from '../data/teams.js'
import { fetchTeamInjuries } from '../data/providers/playerData.js'
import { injuryTable, reportCoversSlate, qbChangeText } from '../lib/injuries.js'
import { usePlayerLink } from '../lib/usePlayerLink.js'
import { fmtAge } from '../lib/format.js'
import injuryReport from '../data/generated/injury-report.json'

// Every listed player with practice participation — only this tab needs it.
let practicePromise = null
const loadPractice = () =>
  (practicePromise ??= import('../data/generated/injury-practice.json').then((m) => m.default).catch(() => null))

const STATUS_TONE = { Out: 'live', Doubtful: 'live', Questionable: 'chalk' }
const fmtDate = (iso) => {
  const d = iso ? new Date(iso) : null
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : null
}

/**
 * Injuries: both teams' official injury report for this week — game status
 * and practice participation for everyone listed — beside ESPN's current
 * designations, which can move between the report's releases. Players on
 * injured reserve and other reserve lists are listed separately: they are
 * not a game-day question.
 */
export default function InjuriesTab({ game, data }) {
  const covers = reportCoversSlate(injuryReport, data)
  const linkFor = usePlayerLink()
  const [espn, setEspn] = useState({ loading: true })
  const [practice, setPractice] = useState(null)

  useEffect(() => {
    let alive = true
    loadPractice().then((p) => {
      if (alive) setPractice(p && p.week === injuryReport.week && p.season === injuryReport.season ? p.practice : {})
    })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    let alive = true
    const ctrl = new AbortController()
    Promise.allSettled([game.away, game.home].map((t) => fetchTeamInjuries(t, { signal: ctrl.signal })))
      .then(([a, h]) => {
        if (!alive) return
        setEspn({
          loading: false,
          [game.away]: a.status === 'fulfilled' ? a.value : null,
          [game.home]: h.status === 'fulfilled' ? h.value : null
        })
      })
    return () => { alive = false; ctrl.abort() }
  }, [game.away, game.home])

  // The quarterback changes the projection already accounts for.
  const qb = game.projection?.qbOut ?? null

  return (
    <div className="stack">
      <section className="panel">
        <div style={{ padding: 'var(--s4)', fontSize: 12, lineHeight: 1.6 }} className="dim">
          {covers ? (
            <>
              Official NFL injury report, week {injuryReport.week} (via nflverse, updated {fmtAge(injuryReport.generatedAt)}).
              Practice participation is each player&apos;s last listed practice of the week. ESPN&apos;s designation
              is fetched live and can change after the report — inactives are only announced 90 minutes before kickoff.
            </>
          ) : (
            <>
              The official report on file is for {injuryReport.week ? `week ${injuryReport.week}${injuryReport.season ? ` of ${injuryReport.season}` : ''}` : 'no week'},
              not this game, so it is not shown here. ESPN&apos;s live designations below are current.
            </>
          )}
        </div>
      </section>

      {['away', 'home'].map((side) => {
        const team = game[side]
        // Game-status entries until the full practice list has loaded.
        const listed = covers ? practice?.[team] ?? injuryReport.teams?.[team] ?? null : null
        const filed = covers && (injuryReport.teamsReported ?? Object.keys(injuryReport.teams ?? {})).includes(team)
        const live = espn[team]
        const { rows, reserve, espnOnly } = injuryTable(listed, live)
        const qbChange = qb?.[side]
        return (
          <section className="panel" key={team}>
            <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--s3)' }}>
                <TeamMark abbr={team} size={28} />
                <div>
                  <div className="eyebrow">{side === 'home' ? 'Home' : 'Away'} · {rows.filter((r) => r.status === 'Out').length} out, {rows.filter((r) => r.status === 'Doubtful').length} doubtful, {rows.filter((r) => r.status === 'Questionable').length} questionable</div>
                  <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>{getTeam(team)?.name ?? team}</h2>
                </div>
              </div>
            </div>
            <div style={{ padding: '0 var(--s4) var(--s4)' }}>
              {qbChange && (
                <p style={{ fontSize: 12, margin: 'var(--s3) 0' }}>
                  <Badge tone="live">QB change</Badge>{' '}
                  {qbChangeText(team, qbChange)}
                  <span className="dim"> The projection already accounts for it — see the Model tab for how much.</span>
                </p>
              )}
              {covers && !filed && (
                <p className="dim" style={{ fontSize: 12 }}>No week {injuryReport.week} report from {team} is on file yet.</p>
              )}
              {rows.length === 0 ? (
                <p className="dim" style={{ fontSize: 12 }}>
                  {filed ? 'Nobody listed this week.' : live ? 'No current ESPN designations.' : espn.loading ? 'Loading ESPN designations…' : 'ESPN designations unavailable right now.'}
                </p>
              ) : (
                <table className="tbl responsive">
                  <thead>
                    <tr>
                      <th>Player</th>
                      <th>Injury</th>
                      <th>Game status</th>
                      <th>Practice</th>
                      <th>ESPN now</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.name}>
                        <td data-label="Player">
                          <span style={{ minWidth: 0, flex: '1 1 auto' }}>
                            <PlayerName name={r.name} team={team} linkFor={linkFor} /> <span className="dim">{r.position}</span>
                          </span>
                        </td>
                        <td data-label="Injury">{r.injury ?? <span className="dim">—</span>}</td>
                        <td data-label="Game status">
                          {r.status ? <Badge tone={STATUS_TONE[r.status] ?? 'quiet'}>{r.status}</Badge> : <span className="dim">{listed ? 'No designation' : '—'}</span>}
                        </td>
                        <td data-label="Practice">{r.practice ?? <span className="dim">—</span>}</td>
                        <td data-label="ESPN now">
                          {r.espn ? (
                            <span style={{ minWidth: 0, flex: '1 1 auto' }}>
                              {r.espn}{fmtDate(r.since) && <span className="dim"> · {fmtDate(r.since)}</span>}
                            </span>
                          ) : <span className="dim">{live ? 'No designation' : '—'}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {espnOnly.length > 0 && (
                <details style={{ marginTop: 'var(--s3)', fontSize: 12 }}>
                  <summary className="dim" style={{ cursor: 'pointer' }}>
                    {espnOnly.length} more with an ESPN designation but not on this week&apos;s official report
                  </summary>
                  <ul className="dim" style={{ margin: 'var(--s2) 0 0', paddingLeft: '1.1rem', lineHeight: 1.7 }}>
                    {espnOnly.map((p) => (
                      <li key={p.name}>
                        <PlayerName name={p.name} team={team} linkFor={linkFor} /> {p.position} — {p.designation}
                        {fmtDate(p.since) && ` since ${fmtDate(p.since)}`}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {reserve.length > 0 && (
                <details style={{ marginTop: 'var(--s3)', fontSize: 12 }}>
                  <summary className="dim" style={{ cursor: 'pointer' }}>
                    {reserve.length} on injured reserve or another reserve list (not eligible this week)
                  </summary>
                  <ul className="dim" style={{ margin: 'var(--s2) 0 0', paddingLeft: '1.1rem', lineHeight: 1.7 }}>
                    {reserve.map((p) => (
                      <li key={p.name}>
                        <PlayerName name={p.name} team={team} linkFor={linkFor} /> {p.position} — {p.designation}
                        {fmtDate(p.since) && ` since ${fmtDate(p.since)}`}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </section>
        )
      })}
    </div>
  )
}
