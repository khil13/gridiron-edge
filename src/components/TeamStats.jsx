import { useState } from 'react'
import TeamMark from './TeamMark.jsx'
import { Segmented } from './Controls.jsx'
import { getTeam } from '../data/teams.js'
import { teamStatTable, TEAM_STATS_META } from '../lib/teamStats.js'
import { fmtAge } from '../lib/format.js'

const rankTone = (rank, teams = 32, better = 'high') => (rank == null || better == null ? 'dim' : rank <= 8 ? 'pos' : rank > teams - 8 ? 'neg' : 'dim')
const SIDES = [{ value: 'offense', label: 'Offense' }, { value: 'defense', label: 'Defense' }, { value: 'tendencies', label: 'Tendencies' }]
const ordinal = (n) => {
  if (n == null) return '—'
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}

function Footnote({ table, side }) {
  return (
    <p className="dim" style={{ fontSize: 11, margin: 0, padding: 'var(--s3) var(--s4) var(--s4)', maxWidth: '90ch' }}>
      Official-style counts from nflverse play-by-play, regular season only: {table.season} through week {table.throughWeek}
      {' '}({table.games} games){table.prior ? `; ${table.prior.season} full season (${table.prior.games} games) shown separately` : ''}.
      Rank is out of {table.teams}, 1st = best on that stat (on tendencies, 1st = most). {TEAM_STATS_META.definitions.yards}{' '}
      {side === 'tendencies' && TEAM_STATS_META.definitions.neutral ? `${TEAM_STATS_META.definitions.neutral} ${TEAM_STATS_META.definitions.passRateOverExpected} ${TEAM_STATS_META.definitions.ftn} ` : ''}
      {TEAM_STATS_META.definitions.pressuresPerDropback} Updated {TEAM_STATS_META.generatedAt ? fmtAge(TEAM_STATS_META.generatedAt) : 'unknown'}.
    </p>
  )
}

/** One team's full offense and defense table, this season and last, with league ranks. */
export function TeamStatsPanel({ abbr }) {
  const [side, setSide] = useState('offense')
  const table = teamStatTable(abbr)
  if (!table) return null
  return (
    <section className="panel" style={{ marginBottom: 'var(--s6)' }}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div>
          <div className="eyebrow">{table.season} regular season · through week {table.throughWeek}</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Team statistics</h2>
        </div>
        <Segmented label="Side of the ball" value={side} onChange={setSide}
          options={SIDES} />
      </div>
      <div className="tbl-scroll">
        <table className="tbl responsive">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Stat</th>
              <th>{table.season}</th>
              <th>Rank</th>
              {table.prior && <th>{table.prior.season}</th>}
            </tr>
          </thead>
          <tbody>
            {table.sides[side].map((r) => (
              <tr key={r.key}>
                <td style={{ textAlign: 'left' }} data-label="Stat">
                  <span style={{ minWidth: 0, flex: '1 1 auto' }}>{r.label}{r.note && <span className="dim"> · {r.note}</span>}</span>
                </td>
                <td className="num" data-label={String(table.season)}>{r.display}</td>
                <td className={`num ${rankTone(r.rank, table.teams, r.better)}`} data-label="Rank">{ordinal(r.rank)}{r.better == null && r.rank != null ? <span className="dim"> most</span> : null}</td>
                {table.prior && (
                  <td className="num dim" data-label={String(table.prior.season)}>
                    <span>{r.priorDisplay} <span style={{ fontSize: 10 }}>({ordinal(r.priorRank)})</span></span>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Footnote table={table} side={side} />
    </section>
  )
}

/** Two teams side by side on every stat, the better number marked. */
export function TeamStatCompare({ a, b }) {
  const [side, setSide] = useState('offense')
  const ta = teamStatTable(a)
  const tb = teamStatTable(b)
  if (!ta || !tb) return null
  const better = (r, o) => (r.better == null || r.value == null || o.value == null || r.value === o.value ? null : (r.better === 'high' ? r.value > o.value : r.value < o.value))
  return (
    <section className="panel" style={{ marginTop: 'var(--s4)' }}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div>
          <div className="eyebrow">{ta.season} regular season · {getTeam(a).name} through week {ta.throughWeek}, {getTeam(b).name} through week {tb.throughWeek}</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Full statistical comparison</h2>
        </div>
        <Segmented label="Side of the ball" value={side} onChange={setSide}
          options={SIDES} />
      </div>
      <div className="tbl-scroll">
        <table className="tbl responsive">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Stat</th>
              <th><span className="row gap-2" style={{ justifyContent: 'flex-end' }}><TeamMark abbr={a} size={16} />{a}</span></th>
              <th><span className="row gap-2" style={{ justifyContent: 'flex-end' }}><TeamMark abbr={b} size={16} />{b}</span></th>
            </tr>
          </thead>
          <tbody>
            {ta.sides[side].map((ra, i) => {
              const rb = tb.sides[side][i]
              const aBetter = better(ra, rb)
              return (
                <tr key={ra.key}>
                  <td style={{ textAlign: 'left' }} data-label="Stat"><span style={{ minWidth: 0, flex: '1 1 auto' }}>{ra.label}</span></td>
                  <td className={`num ${aBetter === true ? 'pos' : ''}`} data-label={a}>
                    <span>{ra.display} <span className="dim" style={{ fontSize: 10 }}>({ordinal(ra.rank)})</span></span>
                  </td>
                  <td className={`num ${aBetter === false ? 'pos' : ''}`} data-label={b}>
                    <span>{rb.display} <span className="dim" style={{ fontSize: 10 }}>({ordinal(rb.rank)})</span></span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <Footnote table={ta} side={side} />
    </section>
  )
}
