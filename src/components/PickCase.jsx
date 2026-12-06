/**
 * The case for a recorded pick and how it could fail (pickCase.js),
 * collapsed by default. Older ledger entries without it render nothing.
 */
export default function PickCase({ pick, open = false }) {
  if (!pick?.evidence && !pick?.risks) return null
  return (
    <details open={open} style={{ fontSize: 12, marginTop: 4, color: 'var(--bone-dim)', fontWeight: 400 }}>
      <summary className="dim" style={{ cursor: 'pointer' }}>
        Why, and how it could fail ({pick.evidence?.length ?? 0} for · {pick.risks?.length ?? 0} against)
      </summary>
      <div style={{ display: 'grid', gap: 'var(--s2)', marginTop: 'var(--s2)', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>
        <div>
          <div className="eyebrow" style={{ color: 'var(--mint)' }}>For</div>
          {pick.evidence?.length
            ? <ul style={{ margin: '4px 0 0', paddingLeft: '1.1rem', lineHeight: 1.6 }}>{pick.evidence.map((t) => <li key={t}>{t}</li>)}</ul>
            : <p className="dim" style={{ margin: '4px 0 0' }}>Nothing beyond the projection itself.</p>}
        </div>
        <div>
          <div className="eyebrow" style={{ color: 'var(--flare)' }}>Against</div>
          <ul className="dim" style={{ margin: '4px 0 0', paddingLeft: '1.1rem', lineHeight: 1.6 }}>{(pick.risks ?? []).map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </div>
    </details>
  )
}
