import { useEffect, useMemo, useState } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Segmented } from '../components/Controls.jsx'
import { getTeam } from '../data/teams.js'
import { href } from '../lib/router.js'
import { decodeHistory, meetings, headToHead, bettingTrends, isDivisional } from '../lib/divisional.js'
import { situationalSplits, commonOpponents, SITUATIONS } from '../lib/situational.js'
import { fmtSigned, fmtAge } from '../lib/format.js'
import { HeadToHead, Trends, ResultsTable } from './DivisionalTab.jsx'

// Every game since 1999 is ~600 KB that only this tab needs.
let historyPromise = null
const loadHistory = () =>
  (historyPromise ??= import('../data/generated/game-history.json').then((m) => ({ file: m.default, games: decodeHistory(m.default) })))

const rec = (r) => (r.t ? `${r.w}-${r.l}-${r.t}` : `${r.w}-${r.l}`)
const ats = (r) => (r.p ? `${r.w}-${r.l}-${r.p}` : `${r.w}-${r.l}`)

/**
 * History: the two teams' meetings since 1999 (for division rivals the
 * Divisional History tab already has them), their common opponents this
 * season, and each team's record by situation — this season and the last
 * three, kept apart.
 */
export default function HistoryTab({ game, season }) {
  const [state, setState] = useState({ status: 'loading', games: null, file: null, error: null })
  const [scope, setScope] = useState(10)
  const [span, setSpan] = useState('current')
  const [showAll, setShowAll] = useState(false)
  useEffect(() => {
    let alive = true
    loadHistory()
      .then(({ file, games }) => alive && setState({ status: 'ready', games, file, error: null }))
      .catch((err) => { historyPromise = null; if (alive) setState({ status: 'error', games: null, file: null, error: err.message }) })
    return () => { alive = false }
  }, [])

  const a = game.away
  const b = game.home
  const divisional = isDivisional(a, b)
  const derived = useMemo(() => {
    if (!state.games) return null
    const list = meetings(state.games, a, b)
    const scoped = scope ? list.slice(0, scope) : list
    const lastSeasonMeetings = list.filter((g) => g.season === season - 1)
    return {
      list,
      scoped,
      h2h: headToHead(list, a, b),
      scopedH2h: headToHead(scoped, a, b),
      trends: bettingTrends(scoped, a, b),
      lastSeasonMeetings,
      common: commonOpponents(state.games, a, b, season),
      splits: {
        [a]: { current: situationalSplits(state.games, a, season, season), last3: situationalSplits(state.games, a, season - 2, season) },
        [b]: { current: situationalSplits(state.games, b, season, season), last3: situationalSplits(state.games, b, season - 2, season) }
      }
    }
  }, [state.games, scope, a, b, season])

  if (state.status === 'loading') return <p className="dim" style={{ fontSize: 12 }}>Loading every game since 1999…</p>
  if (state.status === 'error') return <p className="neg" style={{ fontSize: 12 }}>Couldn&apos;t load the game history ({state.error}).</p>

  const { list, scoped, h2h, scopedH2h, trends, lastSeasonMeetings, common, splits } = derived
  const since = state.file.fromSeason
  return (
    <div style={{ display: 'grid', gap: 'var(--s5)' }}>
      {divisional ? (
        <p className="dim" style={{ fontSize: 12, margin: 0 }}>
          These two are division rivals: their full head-to-head, against the spread and over/under, is on the
          Divisional History tab. Below: common opponents and each team&apos;s record by situation.
        </p>
      ) : (
        <>
          <section className="panel">
            <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
              <div>
                <div className="eyebrow">Historical · {list.length} meetings since {since} · separate from this season&apos;s stats</div>
                <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Head to head</h2>
              </div>
              <Segmented label="How many meetings" value={scope} onChange={setScope}
                options={[{ value: 5, label: 'Last 5' }, { value: 10, label: 'Last 10' }, { value: 20, label: 'Last 20' }, { value: 0, label: `All since ${since}` }]} />
            </div>
            <HeadToHead a={a} b={b} s={scopedH2h} h2h={h2h} scope={scope} since={since} />
            <p className="dim" style={{ fontSize: 12, margin: 0, padding: '0 var(--s4) var(--s4)' }}>
              Last season ({season - 1}): {lastSeasonMeetings.length
                ? lastSeasonMeetings.map((g) => `${g.away} ${g.awayScore} @ ${g.home} ${g.homeScore}`).join(' · ')
                : 'they did not meet'}.
            </p>
          </section>
          {scoped.length > 0 && (
            <section className="panel">
              <div className="panel-head"><div><div className="eyebrow">Against the closing line · {scoped.length} meetings</div><h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Betting history</h2></div></div>
              <Trends a={a} b={b} t={trends} />
            </section>
          )}
          <section className="panel">
            <div className="panel-head"><div><div className="eyebrow">Every meeting, newest first</div><h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Results</h2></div></div>
            <ResultsTable list={showAll ? list : list.slice(0, 10)} a={a} b={b} current={{}} since={since} />
            {list.length > 10 && (
              <div style={{ padding: 'var(--s3) var(--s4)' }}>
                <button className="btn ghost" onClick={() => setShowAll((v) => !v)}>{showAll ? 'Show the last 10' : `Show all ${list.length} meetings`}</button>
              </div>
            )}
          </section>
        </>
      )}

      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">{season} regular season · results against opponents both have played</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Common opponents</h2>
          </div>
        </div>
        {common.rows.length === 0
          ? <p className="dim" style={{ padding: 'var(--s4)', margin: 0 }}>No common opponents yet this season.</p>
          : (
            <>
              <div className="tbl-scroll">
                <table className="tbl responsive compact">
                  <thead><tr><th style={{ textAlign: 'left' }}>Opponent</th><th>{a}</th><th>{b}</th></tr></thead>
                  <tbody>
                    {common.rows.map((r) => (
                      <tr key={r.opp}>
                        <td style={{ textAlign: 'left' }} data-label="Opponent"><span className="row gap-2"><TeamMark abbr={r.opp} size={14} /><a href={href(`team/${r.opp}`)}>{getTeam(r.opp).name}</a></span></td>
                        <td className="num" data-label={a}><span>{r.a.map((g) => `${g.home === a ? 'vs' : '@'} ${g.home === a ? g.homeScore : g.awayScore}–${g.home === a ? g.awayScore : g.homeScore}`).join(', ')} <span className={r.aMargin > 0 ? 'pos' : r.aMargin < 0 ? 'neg' : 'dim'}>({fmtSigned(r.aMargin, 1)})</span></span></td>
                        <td className="num" data-label={b}><span>{r.b.map((g) => `${g.home === b ? 'vs' : '@'} ${g.home === b ? g.homeScore : g.awayScore}–${g.home === b ? g.awayScore : g.homeScore}`).join(', ')} <span className={r.bMargin > 0 ? 'pos' : r.bMargin < 0 ? 'neg' : 'dim'}>({fmtSigned(r.bMargin, 1)})</span></span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="dim" style={{ fontSize: 12, margin: 0, padding: 'var(--s3) var(--s4) var(--s4)' }}>
                Average margin against the {common.rows.length} common opponent{common.rows.length === 1 ? '' : 's'}: {a} {fmtSigned(common.aAvg, 1)}, {b} {fmtSigned(common.bAvg, 1)}.
                Schedules differ in where and when those games were played, so treat it as context.
              </p>
            </>
          )}
      </section>

      <section className="panel">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
          <div>
            <div className="eyebrow">Regular season · straight up, against the spread, over/under</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>By situation</h2>
          </div>
          <Segmented label="Span" value={span} onChange={setSpan}
            options={[{ value: 'current', label: String(season) }, { value: 'last3', label: `${season - 2}–${season}` }]} />
        </div>
        <div className="tbl-scroll">
          <table className="tbl responsive compact">
            <thead><tr><th style={{ textAlign: 'left' }}>Situation</th>{[a, b].map((t) => <th key={t}>{t} SU · ATS · O/U</th>)}</tr></thead>
            <tbody>
              {SITUATIONS.map((s) => {
                const cells = [a, b].map((t) => splits[t][span][s.key])
                if (cells.every((c) => !c.games)) return null
                return (
                  <tr key={s.key}>
                    <td style={{ textAlign: 'left' }} data-label="Situation">{s.label}</td>
                    {[a, b].map((t, i) => {
                      const c = cells[i]
                      return (
                        <td key={t} className="num" data-label={t}>
                          {c.games
                            ? <span>{rec(c.su)} · {c.withLine ? ats(c.ats) : '—'} · {c.withTotal ? `${c.ou.o}-${c.ou.u}${c.ou.p ? `-${c.ou.p}` : ''}` : '—'} <span className="dim">({c.avgFor.toFixed(1)}–{c.avgAgainst.toFixed(1)})</span></span>
                            : <span className="dim">—</span>}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="dim" style={{ fontSize: 11, margin: 0, padding: 'var(--s3) var(--s4) var(--s4)', maxWidth: '90ch' }}>
          Each cell: straight-up record · against the closing spread · over/under, then average points for–against.
          Rest is nflverse&apos;s days since each team&apos;s previous game. Winning and losing opponents are judged by
          their record in that same season ({season} to date). These describe what happened; tested against closing
          lines, records like these have not predicted the next game. Updated {state.file.generatedAt ? fmtAge(state.file.generatedAt) : '—'}.
          Playoff-picture implications are not modelled.
        </p>
      </section>
    </div>
  )
}
