import { describe, it, expect } from 'vitest'
import { teamArticles } from './teamInfo.js'

const tag = (...names) => names.map((description) => ({ type: 'team', description }))
const articles = [
  { headline: 'League-wide uniforms', categories: tag('New England Patriots', 'Buffalo Bills', 'Chicago Bears') },
  { headline: 'Patriots activate Doubs', categories: [...tag('New England Patriots'), { type: 'athlete', description: 'Romeo Doubs' }], links: { web: { href: 'https://espn.com/a' } }, published: '2026-12-05T20:00Z' },
  { headline: 'Bills at Patriots preview', categories: tag('Buffalo Bills', 'New England Patriots') },
  { headline: 'Bears news', categories: tag('Chicago Bears') }
]

describe('teamArticles', () => {
  it('keeps articles about the team, not league-wide pieces that tag everyone', () => {
    const out = teamArticles(articles, 'New England Patriots')
    expect(out.map((a) => a.headline)).toEqual(['Patriots activate Doubs', 'Bills at Patriots preview'])
    expect(out[0].url).toBe('https://espn.com/a')
  })
})
