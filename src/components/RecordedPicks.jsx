import { useEffect, useState } from 'react'
import { Badge } from './Controls.jsx'
import PickCase from './PickCase.jsx'
import { pickLabel } from '../lib/predictionLedger.js'
import { fmtOdds, fmtPct, fmtSigned, fmtAge } from '../lib/format.js'
import { href } from '../lib/router.js'

let ledgerPromise = null
const loadLedger = () =>
  (ledgerPromise ??= import('../data/generated/prediction-ledger.json').then((m) => m.default).catch(() => { ledgerPromise = null; return null }))

const LEVEL_TONE = { high: 'edge', medium: 'chalk', low: 'quiet', 'no edge': 'quiet' }
const DAY = 86400e3

/**
 * This game's picks as the prediction record has them — recorded before
 * kickoff by the scheduled job, with the case for each and how it could
 * fail. Nothing shows for a game the record does not cover (no posted
 * line yet, or more than a week out).
 */
export default function RecordedPicks({ game }) {
  const [entry, setEntry] = useState(undefined)
  useEffect(() => {
    let alive = true
    loadLedger().then((l) => {
      if (!alive) return
      const e = Object.values(l?.entries ?? {}).find((x) => x.home === game.home && x.away === game.away &&
        (!game.kickoff || Math.abs(new Date(x.kickoff) - new Date(game.kickoff)) < 2 * DAY))
      setEntry(e ?? null)
    })
    return () => { alive = false }
  }, [game.home, game.away, game.kickoff])

  if (!entry) return null
  const picks = entry.picks ?? []
  return (
    <section className="panel" style={{ gridColumn: '1 / -1' }}>
      <div className="panel-head" style={{ flexWrap: 'wrap', gap: 'var(--s3)' }}>
        <div>
          <div className="eyebrow">{entry.final ? 'Graded' : `Recorded before kickoff · ${fmtAge(entry.loggedAt)}`}</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>The model&apos;s picks, for and against</h2>
        </div>
        <a className="btn ghost" href={href('card?tab=record')}>Full record</a>
      </div>
      <div style={{ padding: '0 var(--s4) var(--s4)', display: 'grid', gap: 'var(--s3)' }}>
        {picks.map((p) => (
          <div key={p.market} style={{ borderTop: '1px solid var(--line)', paddingTop: 'var(--s3)' }}>
            <div className="row gap-3" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <strong>{pickLabel(p)}</strong>
              <span className="mono dim" style={{ fontSize: 12 }}>{fmtOdds(p.price)}</span>
              <span className="dim" style={{ fontSize: 12 }}>
                model {fmtPct(p.modelProb, 1)}{p.marketProb != null ? ` · market ${fmtPct(p.marketProb, 1)}` : ''}{p.ev != null ? ` · value ${fmtSigned(p.ev * 100, 1)}%` : ''}
              </span>
              <Badge tone={LEVEL_TONE[p.level]}>{p.level}</Badge>
              {p.result && <span className={p.result === 'win' ? 'pos' : p.result === 'loss' ? 'neg' : 'dim'} style={{ fontSize: 12 }}>{p.result}</span>}
            </div>
            <PickCase pick={p} open={p.level !== 'no edge' && !entry.final} />
          </div>
        ))}
        <p className="dim" style={{ fontSize: 11, margin: 0 }}>
          Probability is the model&apos;s chance the pick wins; confidence is how far to trust it. Replayed against closing
          lines since 2010, this model&apos;s leans have not beaten the vig, which is why most picks are capped at low.
        </p>
      </div>
    </section>
  )
}
