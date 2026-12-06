import { useEffect, useMemo, useState } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Badge, Segmented } from '../components/Controls.jsx'
import { summarizeLedger, pickLabel } from '../lib/predictionLedger.js'
import { fmtOdds, fmtPct, fmtSigned, fmtAge } from '../lib/format.js'
import { href } from '../lib/router.js'
import PickCase from '../components/PickCase.jsx'

// The whole season's record can grow to a few hundred KB, so it loads only
// when this tab opens.
let ledgerPromise = null
const loadLedger = () =>
  (ledgerPromise ??= import('../data/generated/prediction-ledger.json').then((m) => m.default))

const HISTORY_URL = 'https://github.com/khil13/gridiron-edge/commits/main/src/data/generated/prediction-ledger.json'
const MARKET_LABEL = { moneyline: 'Moneyline', spread: 'Spread', total: 'Total' }
const LEVEL_ORDER = ['high', 'medium', 'low', 'no edge']
const LEVEL_TONE = { high: 'edge', medium: 'chalk', low: 'quiet', 'no edge': 'quiet' }
// Kickoffs a week apart share a weekday, so the date is always shown.
const whenFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const fmtWhen = (iso) => whenFmt.format(new Date(iso))
const decimalToAmerican = (d) => (d == null ? null : d >= 2 ? Math.round((d - 1) * 100) : Math.round(-100 / (d - 1)))

const clvText = (p) => (p.clv == null ? '—'
  : p.market === 'moneyline' ? `${fmtSigned(p.clv * 100, 1)}%`
  : `${fmtSigned(p.clv, 1)} pts`)

/**
 * The model's permanent record: every pick recorded before kickoff by a
 * scheduled job (scripts/log-predictions.mjs), graded after, never edited.
 */
export default function ModelRecordView() {
  const [state, setState] = useState({ status: 'loading', ledger: null, error: null })
  const [scope, setScope] = useState('all')
  const [sort, setSort] = useState('probability')

  useEffect(() => {
    let alive = true
    loadLedger()
      .then((ledger) => alive && setState({ status: 'ready', ledger, error: null }))
      .catch((err) => { ledgerPromise = null; if (alive) setState({ status: 'error', ledger: null, error: err.message }) })
    return () => { alive = false }
  }, [])

  const ledger = state.ledger
  const summary = useMemo(() => (ledger ? summarizeLedger(ledger, { includeNoEdge: scope === 'all' }) : null), [ledger, scope])
  const entries = useMemo(() => Object.values(ledger?.entries ?? {}).sort((a, b) => (a.kickoff < b.kickoff ? -1 : 1)), [ledger])

  const upcoming = useMemo(() => {
    const picks = entries.filter((e) => !e.final).flatMap((e) => e.picks.map((p) => ({ ...p, entry: e })))
    return picks
      .filter((p) => scope === 'all' || p.level !== 'no edge')
      .sort((a, b) => (sort === 'probability' ? b.modelProb - a.modelProb : (b.ev ?? -9) - (a.ev ?? -9)))
  }, [entries, scope, sort])
  const graded = useMemo(() => entries.filter((e) => e.final).reverse(), [entries])

  if (state.status === 'loading') return <div className="page"><p className="dim">Loading the model&apos;s record…</p></div>
  if (state.status === 'error') return <div className="page"><p className="neg">Couldn&apos;t load the record ({state.error}).</p></div>

  const o = summary.overall
  return (
    <div className="page" style={{ display: 'grid', gap: 'var(--s5)' }}>
      <header className="page-head" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">
            {ledger.season} season · recorded before kickoff{summary.firstLogged ? ` since ${fmtWhen(summary.firstLogged)}` : ''} · updated {ledger.generatedAt ? fmtAge(ledger.generatedAt) : '—'}
          </div>
          <h1 className="page-title">Model record</h1>
        </div>
        <Segmented label="Which picks" value={scope} onChange={setScope}
          options={[{ value: 'all', label: 'Every lean' }, { value: 'edge', label: 'With an edge' }]} />
      </header>

      <section className="panel">
        <div style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s3)', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
          <Tile label="Graded picks" value={o.n} sub={`${summary.games} games · ${summary.pending} upcoming`} />
          <Tile label="Record" value={`${o.wins}-${o.losses}${o.pushes ? `-${o.pushes}` : ''}`} sub={o.winPct != null ? `${fmtPct(o.winPct, 1)} of decided` : 'none decided yet'} />
          <Tile label="Units" value={o.n ? fmtSigned(o.units, 2) : '—'} tone={o.units > 0 ? 'pos' : o.units < 0 ? 'neg' : null} sub="1 unit a pick" />
          <Tile label="Return on stake" value={o.roi != null ? `${fmtSigned(o.roi * 100, 1)}%` : '—'} tone={o.roi > 0 ? 'pos' : o.roi < 0 ? 'neg' : null} />
          <Tile label="Average odds" value={o.avgDecimalOdds ? fmtOdds(decimalToAmerican(o.avgDecimalOdds)) : '—'} />
        </div>
        {summary.accuracy && (
          <p className="dim" style={{ fontSize: 12, margin: 0, padding: '0 var(--s4) var(--s4)' }}>
            Projection accuracy: picked the straight-up winner in {fmtPct(summary.accuracy.winnerPct, 1)} of decided games;
            missed the final margin by {summary.accuracy.marginMae} and the total by {summary.accuracy.totalMae} points on
            average; win-probability Brier score {summary.accuracy.brier} (0.25 is a coin flip, lower is better).
          </p>
        )}
        {o.n === 0 && (
          <p className="dim" style={{ fontSize: 12, margin: 0, padding: '0 var(--s4) var(--s4)' }}>
            No recorded game has finished yet — the record fills in as this week&apos;s games are played and graded.
          </p>
        )}
      </section>

      {o.n > 0 && (
        <section className="panel">
          <div className="panel-head"><h2 style={{ fontSize: 'var(--t-lg)' }}>Breakdown</h2></div>
          <BreakdownTable title="By market" rows={Object.entries(summary.byMarket).map(([k, v]) => [MARKET_LABEL[k] ?? k, v, k])} />
          <BreakdownTable title="By confidence" rows={LEVEL_ORDER.filter((l) => summary.byConfidence[l]).map((l) => [l, summary.byConfidence[l]])} />
          <BreakdownTable title="By month" rows={Object.entries(summary.byMonth).map(([k, v]) => [k, v])} />
        </section>
      )}

      <section className="panel">
        <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
          <div>
            <div className="eyebrow">Recorded and locked in until kickoff</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Upcoming picks</h2>
          </div>
          <Segmented label="Rank by" value={sort} onChange={setSort}
            options={[{ value: 'probability', label: 'By probability' }, { value: 'value', label: 'By value' }]} />
        </div>
        {upcoming.length === 0
          ? <p className="dim" style={{ padding: 'var(--s4)', margin: 0 }}>Nothing recorded for the coming days yet — picks are recorded once a line is posted.</p>
          : (
            <div className="tbl-scroll">
              <table className="tbl responsive">
                <thead><tr><th>Game</th><th>Pick</th><th>Price</th><th>Model chance</th><th>No-vig market</th><th>Value</th><th>Confidence</th><th>Recorded</th></tr></thead>
                <tbody>
                  {upcoming.map((p) => (
                    <tr key={`${p.entry.kickoff}${p.entry.home}${p.market}`}>
                      <td data-label="Game">
                        <a href={href('scores')} className="row gap-2" style={{ minWidth: 0, flex: '1 1 auto', flexWrap: 'wrap' }}>
                          <TeamMark abbr={p.entry.away} size={14} /><TeamMark abbr={p.entry.home} size={14} />
                          <span>{p.entry.away} @ {p.entry.home}</span>
                          <span className="dim">{fmtWhen(p.entry.kickoff)} · proj {p.entry.away} {p.entry.projection.awayPoints}–{p.entry.projection.homePoints}</span>
                        </a>
                      </td>
                      <td data-label="Pick">
                        <span style={{ minWidth: 0, flex: '1 1 auto' }}>
                          <strong>{pickLabel(p)}</strong>
                          <PickCase pick={p} />
                        </span>
                      </td>
                      <td className="num" data-label="Price">{fmtOdds(p.price)}</td>
                      <td className="num" data-label="Model chance">{fmtPct(p.modelProb, 1)}</td>
                      <td className="num dim" data-label="No-vig market">{p.marketProb != null ? fmtPct(p.marketProb, 1) : '—'}</td>
                      <td className={`num ${p.ev > 0 ? 'pos' : 'dim'}`} data-label="Value">{p.ev != null ? `${fmtSigned(p.ev * 100, 1)}%` : '—'}</td>
                      <td data-label="Confidence">
                        <span title={p.cappedFrom ? `Capped from ${p.cappedFrom}: leans this size have not beaten the vig against closing lines since 2010.` : ''}>
                          <Badge tone={LEVEL_TONE[p.level]}>{p.level}</Badge>
                        </span>
                      </td>
                      <td className="num dim" data-label="Recorded"><span>{fmtAge(p.entry.loggedAt)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        <p className="dim" style={{ fontSize: 11, margin: 0, padding: 'var(--s3) var(--s4) var(--s4)' }}>
          <strong>Model chance</strong> is the probability the pick wins; <strong>value</strong> is its expected return at
          the recorded price; <strong>confidence</strong> is how much to trust the model there — not the same thing. Most
          picks are capped at low confidence because, replayed against closing lines since 2010, this model&apos;s leans
          have not beaten the vig.
        </p>
      </section>

      {graded.length > 0 && (
        <section className="panel">
          <div className="panel-head"><h2 style={{ fontSize: 'var(--t-lg)' }}>Graded</h2></div>
          <div className="tbl-scroll">
            <table className="tbl responsive">
              <thead><tr><th>Game</th><th>Final</th><th>Picks</th></tr></thead>
              <tbody>
                {graded.map((e) => (
                  <tr key={`${e.kickoff}${e.home}`}>
                    <td data-label="Game"><span style={{ minWidth: 0, flex: '1 1 auto' }}>{e.away} @ {e.home} <span className="dim">· proj {e.projection.awayPoints}–{e.projection.homePoints}</span></span></td>
                    <td className="num" data-label="Final">{e.final.awayScore}–{e.final.homeScore}</td>
                    <td data-label="Picks">
                      <span style={{ display: 'grid', gap: 2, minWidth: 0, flex: '1 1 auto' }}>
                        {e.picks.filter((p) => scope === 'all' || p.level !== 'no edge').map((p) => (
                          <span key={p.market} className={p.result === 'win' ? 'pos' : p.result === 'loss' ? 'neg' : 'dim'}>
                            {pickLabel(p)} {fmtOdds(p.price)} — {p.result}{p.units != null ? ` (${fmtSigned(p.units, 2)}u)` : ''}
                            <span className="dim"> · CLV {clvText(p)}</span>
                            <PickCase pick={p} />
                          </span>
                        ))}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <p className="dim" style={{ fontSize: 11, margin: 0, maxWidth: '90ch' }}>
        <strong>How this is kept honest.</strong> A scheduled job reproduces the app&apos;s own projection (default
        settings) before kickoff and records the model&apos;s side of the moneyline, spread and total at the line and price
        nflverse has posted. Each game is refreshed until kickoff and then never changed except to grade it; every version
        is in the repository&apos;s{' '}
        <a href={HISTORY_URL} target="_blank" rel="noreferrer" style={{ color: 'var(--gold)' }}>public history</a> with its
        time. Graded at the recorded price, 1 unit a pick. <strong>Closing-line value</strong> compares the recorded number
        with nflverse&apos;s closing line: points for spreads and totals, win chance for moneylines; positive means the
        pick beat the close. Lines are one consensus price, not the best available book.
      </p>
    </div>
  )
}

function Tile({ label, value, sub, tone }) {
  return (
    <div className="panel" style={{ padding: 'var(--s3)' }}>
      <div className="dim" style={{ fontSize: 11 }}>{label}</div>
      <div className={`mono ${tone ?? ''}`} style={{ fontSize: 'var(--t-lg)', marginTop: 2 }}>{value}</div>
      {sub && <div className="dim" style={{ fontSize: 10, marginTop: 2 }}>{sub}</div>}
    </div>
  )
}

function BreakdownTable({ title, rows }) {
  if (!rows.length) return null
  return (
    <div className="tbl-scroll" style={{ marginBottom: 'var(--s3)' }}>
      <table className="tbl responsive compact">
        <thead><tr><th style={{ textAlign: 'left' }}>{title}</th><th>Picks</th><th>Record</th><th>Win %</th><th>Units</th><th>ROI</th><th>Avg CLV</th></tr></thead>
        <tbody>
          {rows.map(([label, v, market]) => (
            <tr key={label}>
              <td style={{ textAlign: 'left' }} data-label={title}><span style={{ textTransform: 'capitalize' }}>{label}</span></td>
              <td className="num" data-label="Picks">{v.n}</td>
              <td className="num" data-label="Record">{v.wins}-{v.losses}{v.pushes ? `-${v.pushes}` : ''}</td>
              <td className="num" data-label="Win %">{v.winPct != null ? fmtPct(v.winPct, 1) : '—'}</td>
              <td className={`num ${v.units > 0 ? 'pos' : v.units < 0 ? 'neg' : ''}`} data-label="Units">{fmtSigned(v.units, 2)}</td>
              <td className="num" data-label="ROI">{v.roi != null ? `${fmtSigned(v.roi * 100, 1)}%` : '—'}</td>
              <td className="num dim" data-label="Avg CLV">
                {v.avgClv == null ? '—' : market === 'moneyline' ? `${fmtSigned(v.avgClv * 100, 1)}%` : market ? `${fmtSigned(v.avgClv, 2)} pts` : 'mixed'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
