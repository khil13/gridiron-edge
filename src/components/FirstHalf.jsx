import { useMemo, useState } from 'react'
import {
  FIRST_HALF, firstHalfExpected, firstHalfMarginDist, firstHalfTotalDist,
  homeCoverProbs, overProbs, halftimeResult, fairLines, sideValue
} from '../lib/firstHalf.js'
import { fmtPct, fmtSpread, fmtSigned } from '../lib/format.js'

const num = (v) => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v))

/**
 * First half: fair 1H spread and total from the model's projection and
 * from the posted full-game line, and the chance of each side at a 1H line
 * the visitor enters from their own book (no first-half lines are
 * connected — that needs a live odds feed with period markets).
 */
export default function FirstHalfPanel({ game }) {
  const proj = game.projection
  const posted = game.market && !game.market.simulated ? game.market.consensus : null
  const [spread, setSpread] = useState('')
  const [spreadOdds, setSpreadOdds] = useState('-110')
  const [total, setTotal] = useState('')
  const [totalOdds, setTotalOdds] = useState('-110')

  const sources = useMemo(() => {
    const out = []
    if (proj) out.push({ key: 'model', label: 'Model', margin: proj.margin, total: proj.total })
    if (posted?.spreadHome != null || posted?.total != null) {
      out.push({ key: 'market', label: 'Posted line', margin: posted.spreadHome == null ? null : -posted.spreadHome, total: posted.total })
    }
    return out.map((s) => {
      const md = firstHalfMarginDist(s.margin)
      const td = firstHalfTotalDist(s.total)
      return { ...s, md, td, exp: firstHalfExpected(s), fair: fairLines(md, td), ht: md ? halftimeResult(md) : null }
    })
  }, [proj, posted?.spreadHome, posted?.total])

  if (!sources.length || !FIRST_HALF?.fit) return null
  const L = num(spread)
  const T = num(total)
  const f = FIRST_HALF.fit

  return (
    <div style={{ marginTop: 'var(--s4)', paddingTop: 'var(--s4)', borderTop: '1px solid var(--line)' }}>
      <div className="eyebrow" style={{ marginBottom: 'var(--s3)' }}>First half</div>
      <table className="tbl responsive">
        <thead>
          <tr><th>From</th><th>Fair 1H spread ({game.home})</th><th>Fair 1H total</th><th>Leading at half</th></tr>
        </thead>
        <tbody>
          {sources.map((s) => (
            <tr key={s.key}>
              <td data-label="From">{s.label}</td>
              <td className="num" data-label={`Fair 1H spread (${game.home})`}>
                {s.fair.homeSpread == null ? '—' : <span>{fmtSpread(s.fair.homeSpread)} <span className="dim">({fmtSigned(-s.exp.margin, 1)} expected)</span></span>}
              </td>
              <td className="num" data-label="Fair 1H total">
                {s.fair.total == null ? '—' : <span>{s.fair.total} <span className="dim">({s.exp.total.toFixed(1)} expected)</span></span>}
              </td>
              <td className="num" data-label="Leading at half">
                {s.ht ? <span style={{ minWidth: 0, flex: '1 1 auto', whiteSpace: 'normal' }}>{game.home} {fmtPct(s.ht.home)} · tied {fmtPct(s.ht.tie)} · {game.away} {fmtPct(s.ht.away)}</span> : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div style={{ display: 'grid', gap: 'var(--s3)', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', marginTop: 'var(--s3)' }}>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>Your book&apos;s 1H spread ({game.home})</span>
          <input type="number" step="0.5" placeholder="-3.5" value={spread} onChange={(e) => setSpread(e.target.value)} />
        </label>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>Spread price</span>
          <input inputMode="numeric" placeholder="-110" value={spreadOdds} onChange={(e) => setSpreadOdds(e.target.value)} />
        </label>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>1H total</span>
          <input type="number" step="0.5" placeholder="22.5" value={total} onChange={(e) => setTotal(e.target.value)} />
        </label>
        <label className="field"><span className="dim" style={{ fontSize: 11 }}>Total price</span>
          <input inputMode="numeric" placeholder="-110" value={totalOdds} onChange={(e) => setTotalOdds(e.target.value)} />
        </label>
      </div>

      {(L != null || T != null) && (
        <ul className="dim" style={{ fontSize: 12, margin: 'var(--s3) 0 0', paddingLeft: '1.1rem', lineHeight: 1.7 }}>
          {sources.map((s) => {
            const parts = []
            if (L != null && s.md) {
              const p = homeCoverProbs(s.md, L)
              const home = sideValue(p, num(spreadOdds))
              const away = sideValue({ win: p.lose, push: p.push, lose: p.win }, num(spreadOdds))
              const best = (home.winProb ?? 0) >= (away.winProb ?? 0) ? [game.home, fmtSpread(L), home] : [game.away, fmtSpread(-L), away]
              parts.push(`${best[0]} ${best[1]} covers ${fmtPct(best[2].winProb)} of decided games${p.push > 0.005 ? ` (${fmtPct(p.push)} push)` : ''}${best[2].ev != null ? `, ${fmtSigned(best[2].ev * 100, 1)}% EV at ${spreadOdds}` : ''}`)
            }
            if (T != null && s.td) {
              const p = overProbs(s.td, T)
              const over = sideValue(p, num(totalOdds))
              const under = sideValue({ win: p.lose, push: p.push, lose: p.win }, num(totalOdds))
              const best = (over.winProb ?? 0) >= (under.winProb ?? 0) ? ['Over', over] : ['Under', under]
              parts.push(`${best[0]} ${T} ${fmtPct(best[1].winProb)}${p.push > 0.005 ? ` (${fmtPct(p.push)} push)` : ''}${best[1].ev != null ? `, ${fmtSigned(best[1].ev * 100, 1)}% EV at ${totalOdds}` : ''}`)
            }
            return parts.length ? <li key={s.key}><strong style={{ color: 'var(--bone-dim)' }}>{s.label}:</strong> {parts.join(' · ')}</li> : null
          })}
        </ul>
      )}

      <p className="dim" style={{ fontSize: 11, margin: 'var(--s3) 0 0', maxWidth: '78ch' }}>
        Since {FIRST_HALF.recentSeasons[0]}, first halves have produced {(f.total.k * 100).toFixed(1)}% of the closing total and{' '}
        {(f.margin.k * 100).toFixed(0)}% of the closing spread (favorites build their leads early); {fmtPct(FIRST_HALF.tieRate)} of
        halves since {FIRST_HALF.seasons[0]} were tied. Chances come from the real first halves of {FIRST_HALF.games.toLocaleString()} games
        at a similar full-game line, not a smooth curve. No team &quot;fast starter&quot; adjustment is made — a team&apos;s first halves so far
        this season have not predicted its next one (r = {FIRST_HALF.teamTendency.fastStartCorrelation.toFixed(2)}). The model has not beaten
        full-game closing lines, so the posted-line row is the better baseline. First-half lines are not connected here — that needs a
        live odds feed with period markets (e.g. The Odds API with a key).
      </p>
    </div>
  )
}
