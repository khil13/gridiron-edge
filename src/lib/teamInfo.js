import { useEffect, useState } from 'react'

/**
 * teamInfo.js — a team's depth chart and head coach (depth-charts.json,
 * scripts/fetch-depth-charts.mjs) and its recent news (ESPN, live).
 */

let depthPromise = null
export const loadDepthCharts = () =>
  (depthPromise ??= import('../data/generated/depth-charts.json').then((m) => m.default).catch((err) => { depthPromise = null; throw err }))

/** One team's depth-chart entry (with its head coach), null while loading. */
export function useDepthChart(abbr) {
  const [state, setState] = useState({ file: null, error: null })
  useEffect(() => {
    let alive = true
    loadDepthCharts().then((file) => alive && setState({ file, error: null })).catch((e) => alive && setState({ file: null, error: e.message }))
    return () => { alive = false }
  }, [])
  return { team: state.file?.teams?.[abbr] ?? null, file: state.file, error: state.error }
}

// Same two ESPN hosts as the roster feed (playerData.js), tried in order.
const NEWS_URLS = [
  'https://site.web.api.espn.com/apis/site/v2/sports/football/nfl/news?limit=50',
  'https://site.api.espn.com/apis/site/v2/sports/football/nfl/news?limit=50'
]

/**
 * ESPN's league news feed tags each article with the teams it is about;
 * its team filter is ignored, so articles are picked here: tagged with
 * this team and at most `maxTeams` teams in all (a league-wide piece
 * tagged with all 32 is not team news).
 */
export function teamArticles(articles, teamFullName, { maxTeams = 2, limit = 6 } = {}) {
  return (articles ?? [])
    .filter((a) => {
      const teams = (a.categories ?? []).filter((c) => c.type === 'team').map((c) => c.description)
      return teams.includes(teamFullName) && teams.length <= maxTeams
    })
    .slice(0, limit)
    .map((a) => ({
      headline: a.headline,
      description: a.description ?? null,
      published: a.published ?? a.lastModified ?? null,
      url: a.links?.web?.href ?? null,
      type: a.type ?? null
    }))
}

let newsPromise = null
let newsAt = 0
export function fetchLeagueNews({ signal } = {}) {
  // One request serves every team page for ten minutes.
  if (!newsPromise || Date.now() - newsAt > 10 * 60e3) {
    newsAt = Date.now()
    newsPromise = (async () => {
      let lastError
      for (const url of NEWS_URLS) {
        try {
          const r = await fetch(url, { signal })
          if (!r.ok) throw new Error(`ESPN news returned ${r.status}`)
          return (await r.json()).articles ?? []
        } catch (err) {
          if (signal?.aborted) throw err
          lastError = err
        }
      }
      throw lastError
    })().catch((err) => { newsPromise = null; throw err })
  }
  return newsPromise
}
