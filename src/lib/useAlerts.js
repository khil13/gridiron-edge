import { useMemo } from 'react'
import { useStore } from './store.jsx'
import { buildAlerts } from './alerts.js'
import { reportCoversSlate } from './injuries.js'
import injuryReport from '../data/generated/injury-report.json'

/** Alerts for the visitor's watchlist on the current slate, newest-first order as built, with unseen ones marked. */
export function useAlerts(data) {
  const { watchlist, seenAlerts } = useStore()
  return useMemo(() => {
    const report = data && reportCoversSlate(injuryReport, data) ? injuryReport : null
    const all = buildAlerts({ watchlist, games: data?.games ?? [], report })
    const seen = new Set(seenAlerts)
    return { all: all.map((a) => ({ ...a, unseen: !seen.has(a.id) })), unseen: all.filter((a) => !seen.has(a.id)) }
  }, [watchlist, seenAlerts, data])
}
