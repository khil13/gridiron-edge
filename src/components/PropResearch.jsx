import { useEffect, useMemo, useState } from 'react'
import { Badge } from './Controls.jsx'
import { href } from '../lib/router.js'
import { fmtPct, fmtOdds } from '../lib/format.js'
import { normPropName } from '../lib/props.js'
import { defenseSpots } from '../lib/matchup.js'
import { PROP_MARKETS, startingLine, researchRows, usageTrend, priceView, DEFENSE_SPOT_FOR } from '../lib/propResearch.js'
import { fetchRoster } from '../data/providers/playerData.js'
import injuryReport from '../data/generated/injury-report.json'

const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd']
  const v = n % 100
  return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`
}
const fmtVal = (v) => (v == null ? '—' : Number.isInteger(v) ? String(v) : v.toFixed(1))

/**
 * The prop research center for one player: pick a market, enter the line
 * (and the prices, if you have them), and see how his real games stack up —
 * with his usage, health and this week's opponent beside it.
 */
export default function PropResearch({ player, season, group, nextGame, nextOpp }) {
  const markets = PROP_MARKETS[group] ?? []
  const [marketKey, setMarketKey] = useState(markets[0]?.key)
  const market = markets.find((m) => m.key === marketKey) ?? markets[0]
  const curGames = useMemo(() => player.games.filter((g) => g.s === season), [player, season])
  const [line, setLine] = useState(() => startingLine(market, curGames.length ? curGames : player.games))
  const [overOdds, setOverOdds] = useState('')
  const [underOdds, setUnderOdds] = useState('')
  const [espnStatus, setEspnStatus] = useState({ loading: group !== 'DEF', status: null })

  useEffect(() => { setLine(startingLine(market, curGames.length ? curGames : player.games)) }, [marketKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Live injury designation from ESPN's roster (skill positions), beside the
  // official weekly report (nflverse) when this week's has been published.
  useEffect(() => {
    if (group === 'DEF') return
    let alive = true
    fetchRoster(player.team)
      .then((r) => {
        const me = r.players.find((p) => normPropName(p.name) === normPropName(player.name))
        if (alive) setEspnStatus({ loading: false, status: me ? (me.injury && !/active/i.test(me.injury) ? me.injury : 'Active') : 'Not on the active roster' })
      })
      .catch(() => alive && setEspnStatus({ loading: false, status: null }))
    return () => { alive = false }
  }, [player.team, player.name, group])

  const official = (injuryReport.teams?.[player.team] ?? []).find((p) => normPropName(p.name) === normPropName(player.name))
  const reportHasTeam = !!injuryReport.teams?.[player.team]
  const rows = researchRows(player, season, market, Number(line) || 0, nextOpp)
  const usage = usageTrend(player, season)
  const prices = priceView(overOdds, underOdds)

  // This week's opponent against the matching position and stat.
  const spotTemplate = DEFENSE_SPOT_FOR[group]?.[market.key]
  const spotKey = spotTemplate?.replace('{POS}', player.position)
  const opp = nextOpp ? defenseSpots(nextOpp) : null
  const oppSpot = spotKey ? opp?.spots.find((s) => s.key === spotKey) : null

  return (
    <section className="panel">
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div>
          <div className="eyebrow">Prop research · enter your book&apos;s line</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Against the line</h2>
        </div>
        <div className="field" style={{ minWidth: 0 }}>
          <select value={market.key} onChange={(e) => setMarketKey(e.target.value)} style={{ maxWidth: '100%' }}>
            {markets.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
          </select>
        </div>
      </div>

      <div style={{ padding: '0 var(--s4) var(--s3)', display: 'grid', gap: 'var(--s3)', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))' }}>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>Line</span>
          <input type="number" step="0.5" value={line} onChange={(e) => setLine(e.target.value)} disabled={market.yesNo} />
        </label>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>Over price</span>
          <input inputMode="numeric" placeholder="-110" value={overOdds} onChange={(e) => setOverOdds(e.target.value)} />
        </label>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>Under price</span>
          <input inputMode="numeric" placeholder="-110" value={underOdds} onChange={(e) => setUnderOdds(e.target.value)} />
        </label>
      </div>
      <p className="dim" style={{ fontSize: 11, margin: 0, padding: '0 var(--s4) var(--s3)' }}>
        {market.yesNo ? 'Yes/no market: "over" means he did it at least once.' : 'The line starts at his season average; change it to your book’s number.'}
        {prices && <> Your prices imply over {fmtPct(prices.overImplied, 1)} / under {fmtPct(prices.underImplied, 1)}; without the vig, {fmtPct(prices.overNoVig, 1)} / {fmtPct(prices.underNoVig, 1)}.</>}
      </p>

      <div className="tbl-scroll">
        <table className="tbl responsive compact">
          <thead><tr><th style={{ textAlign: 'left' }}>Games</th><th>G</th><th>Over</th><th>Under</th><th>Hit %</th><th>Average</th><th>Median</th><th>Results, newest first</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td style={{ textAlign: 'left' }} data-label="Games"><span style={{ minWidth: 0, flex: '1 1 auto' }}><strong>{r.label}</strong> <span className="dim">{r.coverage}</span></span></td>
                <td className="num" data-label="G">{r.games}</td>
                <td className="num" data-label="Over">{r.over}</td>
                <td className="num" data-label="Under">{r.under}{r.push ? <span className="dim"> · {r.push} push</span> : null}</td>
                <td className="num" data-label="Hit %">{r.overPct != null ? fmtPct(r.overPct, 0) : '—'}</td>
                <td className="num" data-label="Average">{fmtVal(r.average)}</td>
                <td className="num" data-label="Median">{fmtVal(r.median)}</td>
                <td className="num dim" data-label="Results"><span style={{ minWidth: 0, flex: '1 1 auto', fontSize: 11 }}>{r.values.slice(0, 15).join(' · ')}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))' }}>
        <div className="panel" style={{ padding: 'var(--s3)' }}>
          <div className="eyebrow">Usage and playing time</div>
          <table className="tbl compact" style={{ marginTop: 6 }}>
            <thead><tr><th style={{ textAlign: 'left' }} /><th>{season}</th><th>Last 5</th><th>Last 3</th></tr></thead>
            <tbody>
              {usage.map((u) => (
                <tr key={u.label}>
                  <td style={{ textAlign: 'left' }}>{u.label}</td>
                  {['season', 'last5', 'last3'].map((k) => (
                    <td key={k} className="num">{u[k] == null ? '—' : u.kind === 'pct' ? fmtPct(u[k], 0) : u[k].toFixed(1)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="dim" style={{ fontSize: 10, marginTop: 4 }}>Recent snap share is the best real guide to playing time this week.</div>
        </div>
        <div className="panel" style={{ padding: 'var(--s3)', display: 'grid', gap: 6, alignContent: 'start' }}>
          <div className="eyebrow">Health</div>
          {group !== 'DEF' && (
            <div style={{ fontSize: 13 }}>
              ESPN roster: {espnStatus.loading ? <span className="dim">checking…</span> : espnStatus.status
                ? <Badge tone={espnStatus.status === 'Active' ? 'quiet' : 'live'}>{espnStatus.status}</Badge>
                : <span className="dim">unavailable</span>}
            </div>
          )}
          <div style={{ fontSize: 13 }}>
            Official report (week {injuryReport.week}):{' '}
            {official
              ? <><Badge tone="live">{official.status ?? 'Listed'}</Badge> <span className="dim">{official.injury}{official.practiceStatus ? ` · ${official.practiceStatus}` : ''}</span></>
              : reportHasTeam ? <span className="dim">not listed</span> : <span className="dim">not yet published for {player.team} this week</span>}
          </div>
        </div>
        <div className="panel" style={{ padding: 'var(--s3)', display: 'grid', gap: 6, alignContent: 'start' }}>
          <div className="eyebrow">This week&apos;s opponent</div>
          {nextOpp ? (
            <>
              <div style={{ fontSize: 13 }}>{nextGame?.home === player.team ? 'vs' : '@'} {nextOpp}</div>
              {oppSpot
                ? <div style={{ fontSize: 13 }}>Allows {fmtVal(oppSpot.perGame)} {oppSpot.label.toLowerCase()} a game to all {oppSpot.to} — <strong>{ordinal(oppSpot.rank)} most</strong> <span className="dim">(league avg {fmtVal(oppSpot.leagueAvg)})</span></div>
                : <div className="dim" style={{ fontSize: 12 }}>No positional ranking for this market.</div>}
              {nextGame && <a href={href(`game/${nextGame.id}`)} style={{ color: 'var(--gold)', fontSize: 12 }}>The model&apos;s projection is on the game&apos;s Props tab</a>}
            </>
          ) : <div className="dim" style={{ fontSize: 12 }}>No upcoming game on the current slate.</div>}
        </div>
      </div>
      <p className="dim" style={{ fontSize: 11, margin: 0, padding: '0 var(--s4) var(--s4)', maxWidth: '90ch' }}>
        <strong>Hit rates describe what happened, not what will.</strong> A player who cleared a line in most recent games is
        usually priced for it already; a recent streak is not a reason to bet the over (or a slump the under) on its own.
        Use them beside his usage, health, the matchup and the model&apos;s projection. Regular-season games only.
        {prices ? '' : ` ${fmtOdds(-110)} is a typical price if you don't have one.`}
      </p>
    </section>
  )
}
