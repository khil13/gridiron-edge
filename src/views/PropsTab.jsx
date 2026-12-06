import { useState, useMemo } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Badge, Empty, Segmented } from '../components/Controls.jsx'
import { StatBar } from '../components/Charts.jsx'
import { getTeam } from '../data/teams.js'
import { useStore } from '../lib/store.jsx'
import { fetchGameRosters } from '../data/providers/playerData.js'
import { fetchGameProps, PROPS_CREDIT_COST } from '../data/providers/oddsApiProvider.js'
import {
  projectPassingTouchdowns, projectVolume, availableMarkets,
  projectFirstQuarter, VOLUME_MARKETS, analyseAnytimeTouchdowns, normPropName, isRuledOut
} from '../lib/props.js'
import { impliedProb, expectedValue, kelly, validPrice, PRICE_MAX } from '../lib/odds.js'
import { fmtOdds, fmtPct, fmtMoney, fmtSigned, ordinal } from '../lib/format.js'
import { IMPLAUSIBLE_EV } from '../lib/card.js'

/**
 * Touchdown props.
 *
 * Loaded on demand rather than with the page. Props markets cost about ten
 * API credits each per game, so quietly fetching them for a whole slate
 * would spend most of a free month's quota on games nobody opened.
 *
 * These are also the markets where the model is least trustworthy and the
 * books hold the most, so the caveats are shown alongside the numbers rather
 * than in a footnote.
 */
import { PlayerName } from '../components/Players.jsx'
import { usePlayerLink } from '../lib/usePlayerLink.js'

const fmtPts = (n) => (Math.round(n * 2) / 2).toFixed(1).replace(/\.0$/, '')

export default function PropsTab({ game, data }) {
  const { settings, oddsKey, manualPrices, dispatch } = useStore()
  const [state, setState] = useState({ status: 'idle' })
  const entered = manualPrices[game.id] || {}

  // Player projections scale to the posted line's implied team totals when
  // there is one (scoringContext.js), the model's otherwise.
  const proj = game.propContext ?? game.projection

  const load = async () => {
    setState({ status: 'loading' })
    try {
      // Rosters need no key and should basically always work; the Odds API
      // call needs one and is the thing most likely to fail (an exhausted
      // free-tier quota is the documented common case). Fetching them
      // independently means a dead odds key degrades to the model's own
      // numbers with manual pricing rather than taking the whole tab down —
      // which is the point of that fallback existing at all.
      const rosters = await fetchGameRosters(game)
      let props = null
      let propsError = null
      if (oddsKey) {
        try {
          props = await fetchGameProps({ apiKey: oddsKey, game })
        } catch (err) {
          propsError = err.message
        }
      }
      setState({ status: 'ready', rosters, props, propsError })
    } catch (err) {
      setState({ status: 'error', error: err.message })
    }
  }

  const onPrice = (key, price) =>
    dispatch({ type: 'setManualPrice', gameId: game.id, key, price })

  const analysis = useMemo(() => {
    if (state.status !== 'ready' || !proj) return null
    return analyse({
      game, proj, settings, ratings: data.ratings,
      rosters: state.rosters, props: state.props, entered
    })
  }, [state, game, proj, settings, data.ratings, entered])

  if (!proj) {
    return <Empty title="No projection">This game has teams the rating file does not cover.</Empty>
  }

  if (state.status === 'idle') {
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Loaded only when you ask</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Touchdown props</h2>
          </div>
        </div>
        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 13, marginTop: 0, maxWidth: '75ch' }}>
            Anytime scorers and quarterback passing touchdowns, priced against the model.
            {oddsKey
              ? ` Fetching costs about ${PROPS_CREDIT_COST} API credits for this game, which is why it is not loaded automatically.`
              : ' No odds key is connected, so this will show the model\u2019s own numbers with nothing to compare them against.'}
          </p>
          <button className="btn primary" onClick={load}>
            Load props for this game
          </button>
        </div>
      </section>
    )
  }

  if (state.status === 'loading') {
    return <Empty title="Loading">Pulling rosters and prices.</Empty>
  }

  if (state.status === 'error') {
    return (
      <Empty title="Could not load props">
        {state.error} Nothing else on this page is affected.
      </Empty>
    )
  }

  return (
    <div style={{ display: 'grid', gap: 'var(--s4)' }}>
      {state.propsError && (
        <p className="dim" style={{ fontSize: 12, margin: 0 }}>
          Live prices unavailable ({state.propsError}). Showing the model&apos;s own numbers —
          type in your book&apos;s price below to get EV against it.
        </p>
      )}
      {proj && (
        <p className="dim" style={{ fontSize: 12, margin: 0 }}>
          Scaled to {game.away} {fmtPts(proj.awayTeamTotal)} · {game.home} {fmtPts(proj.homeTeamTotal)} points
          {proj.contextSource === 'line'
            ? ' — the team totals implied by the posted line, which has been the more accurate number. The model alone had '
              + `${game.away} ${fmtPts(proj.model.awayTeamTotal)} · ${game.home} ${fmtPts(proj.model.homeTeamTotal)}.`
            : ' — the model\u2019s projection; no line is posted for this game yet.'}
        </p>
      )}
      <Caveats analysis={analysis} game={game} rosters={state.rosters} />
      <PlayerCompare rosters={state.rosters} game={game} />
      <Volume analysis={analysis} entered={entered} onPrice={onPrice} />
      <FirstQuarter analysis={analysis} game={game} entered={entered} onPrice={onPrice} />
      <Anytime
        analysis={analysis}
        game={game}
        entered={entered}
        onPrice={(key, price) => dispatch({ type: 'setManualPrice', gameId: game.id, key, price })}
        onClear={() => dispatch({ type: 'clearManualPrices', gameId: game.id })}
      />
      <Passing analysis={analysis} game={game} />
    </div>
  )
}

/* ---------- the maths, in one place ---------- */

function analyse({ game, proj, settings, ratings, rosters, props, entered = {} }) {
  // analyseAnytimeTouchdowns() (lib/props.js) blends each player's own
  // per-game touchdown rate against his positional prior — shared with the
  // Card of the day so the two never drift apart.
  const { anytime: rawAnytime, projected, teamCtx, devig: dv, hasPrices } = analyseAnytimeTouchdowns({ game, proj, rosters, props })
  const byName = new Map(projected.map((p) => [normName(p.name), p]))
  const pricedKeys = new Set(rawAnytime.map((e) => e.key))

  const anytime = rawAnytime.map((e) => ({
    ...e,
    // If the posted field for this team could not be devigged, the raw price
    // still carries the book's entire margin. Reporting an EV against it
    // would show a large edge on nearly every player that is nothing but the
    // vig, so no EV is claimed — the row is shown, flagged, without one.
    stake: e.devigged
      ? kelly(e.model.prob, e.price, 0, settings.kellyFraction) * settings.bankroll
      : 0
  }))

  // Players the model rates but no feed priced. These are the rows you type
  // a sportsbook's number into: the EV is then computed against the price
  // you would actually be taking, which is the number that decides the bet.
  const unpriced = projected
    .filter((p) => !pricedKeys.has(normName(p.name)))
    .map((p) => {
      const price = entered[normName(p.name)]
      const numeric = Number(price)
      const typed = price != null && price !== ''
      const valid = typed && validPrice(numeric)
      if (!valid) return { ...p, manualPrice: null, badPrice: typed }

      const ev = expectedValue(p.prob, numeric)
      // A twenty-five percent edge on a touchdown prop is not an edge, it is
      // the model being wrong about a player — usually a backup handed too
      // much of the team's scoring. Flagged rather than celebrated.
      const implausible = ev > 0.25

      return {
        ...p,
        manualPrice: numeric,
        ev,
        implausible,
        impliedProb: impliedProb(numeric),
        stake: implausible
          ? 0
          : kelly(p.prob, numeric, 0, settings.kellyFraction) * settings.bankroll
      }
    })
    .sort((a, b) => {
      // Anything priced floats to the top, best edge first.
      if (a.ev != null && b.ev != null) return b.ev - a.ev
      if (a.ev != null) return -1
      if (b.ev != null) return 1
      return b.prob - a.prob
    })

  // Quarterback passing touchdowns.
  const passing = []
  for (const side of ['home', 'away']) {
    const team = side === 'home' ? game.home : game.away
    const points = side === 'home' ? proj.homeTeamTotal : proj.awayTeamTotal
    const model = projectPassingTouchdowns(points)
    const offers = (props?.passing ?? []).filter((o) => {
      const p = byName.get(normName(o.player))
      return p && p.team === team
    })
    for (const o of offers) {
      const outcome = o.side === 'over' ? model.over(o.line) : model.under(o.line)
      const twoWay = (props.passing || []).filter(
        (x) => normName(x.player) === normName(o.player) && x.line === o.line && x.book === o.book
      )
      const fair = fairTwoWay(twoWay, o.side, outcome)
      passing.push({
        ...o, team, lambda: model.lambda,
        modelProb: outcome.win, push: outcome.push, fair,
        ev: expectedValue(outcome.win, o.price, outcome.push),
        stake: kelly(outcome.win, o.price, outcome.push, settings.kellyFraction) * settings.bankroll
      })
    }
    if (!offers.length) {
      passing.push({ team, lambda: model.lambda, modelOnly: true, model })
    }
  }

  // Volume markets, per player, only where a real season rate exists.
  const teamAverages = {
    [game.home]: ratingFor(game.home),
    [game.away]: ratingFor(game.away)
  }
  function ratingFor(team) {
    // The team's own scoring rate is the baseline this game is compared to.
    return teamStatsFor(team) ?? 22
  }
  function teamStatsFor(team) {
    const r = ratings?.[team]
    return r?.ppg ?? null
  }

  const volume = []
  // A ruled-out player gets no row at all — his season rate scaled "as if
  // he's playing today" would be actively misleading next to a real EV and
  // stake, not just a number worth a caveat badge. Questionable/Doubtful
  // still show: the Caveats panel's own warning about inactives applies to
  // them, since they might genuinely still play.
  for (const p of rosters.players.filter((p) => !isRuledOut(p.injury))) {
    const teamPoints = p.team === game.home ? proj.homeTeamTotal : proj.awayTeamTotal
    const teamAverage = teamAverages[p.team] ?? 22
    const opponent = p.team === game.home ? game.away : game.home
    const marginForTeam = p.team === game.home ? proj.margin : -proj.margin
    for (const market of availableMarkets(p)) {
      const v = projectVolume(p, market, { teamPoints, teamAverage, opponent, marginForTeam })
      if (!v) continue
      volume.push({ player: p, ...v, team: p.team, role: p.role, injury: p.injury })
    }
  }

  const firstQuarter = projectFirstQuarter(proj.homeTeamTotal, proj.awayTeamTotal)

  return {
    anytime,
    volume,
    firstQuarter,
    unpriced: unpriced.slice(0, 8),
    passing: passing.sort((a, b) => (b.ev ?? -1) - (a.ev ?? -1)),
    devig: dv,
    teamCtx,
    hasPrices,
    hasTouchdownData: rosters.hasTouchdownData,
    depthKnown: rosters.depthKnown,
    statsSeason: rosters.statsSeason,
    usedPriorSeason: rosters.usedPriorSeason,
    statsNote: rosters.statsNote
  }
}

/** Two-way devig for a QB line when both sides are posted. */
function fairTwoWay(offers, side, outcome) {
  const over = offers.find((o) => o.side === 'over')
  const under = offers.find((o) => o.side === 'under')
  if (!over || !under) return null
  const a = impliedProb(over.price)
  const b = impliedProb(under.price)
  const total = a + b
  if (total <= 0) return null
  return side === 'over' ? a / total : b / total
}

const normName = normPropName

/* ---------- UI ---------- */

/* ---------- Player comparison ---------- */

// Per-game rates, not season totals — a player with 188 yards in two games
// and one with 200 in four are not close, and a raw total would say they are.
const COMPARE_ROWS = [
  { key: 'receivingYards', label: 'Receiving yards/gm' },
  { key: 'receptions', label: 'Receptions/gm' },
  { key: 'targets', label: 'Targets/gm' },
  { key: 'rushingYards', label: 'Rushing yards/gm' },
  { key: 'rushingAttempts', label: 'Rush attempts/gm' },
  { key: 'passingYards', label: 'Passing yards/gm' },
  { key: 'passingAttempts', label: 'Pass attempts/gm' },
  { key: 'passingTouchdowns', label: 'Passing TDs/gm' }
]

const NGS_ROWS = [
  { key: 'targetShareAirYards', label: 'Share of team air yards (%)', fmt: (v) => v.toFixed(1) },
  { key: 'avgSeparation', label: 'Avg separation (yds)', fmt: (v) => v.toFixed(1) },
  { key: 'avgCushion', label: 'Avg cushion (yds)', fmt: (v) => v.toFixed(1) },
  { key: 'avgIntendedAirYards', label: 'Air yards per target', fmt: (v) => v.toFixed(1) },
  { key: 'yacAboveExpectation', label: 'YAC over expected', fmt: (v) => fmtSigned(v, 1) }
]

/**
 * Any two players from this game's two rosters, stat for stat — built from
 * the same real per-game rates (bundled nflverse season stats) and, when
 * the bundled snapshot has it, Next Gen Stats the rest of this tab already
 * uses. Nothing fetched twice: this reads the roster this tab already
 * pulled in to build the props above.
 */
function PlayerCompare({ rosters, game }) {
  // Only players who can play, and each side opens on its most productive
  // skill player (rushing plus receiving yards a game) rather than whoever
  // sorts first alphabetically, which put an injured-reserve receiver up front.
  const skillPlayers = useMemo(
    () => rosters.players.filter((p) => !isRuledOut(p.injury)).sort((a, b) => a.name.localeCompare(b.name)),
    [rosters.players]
  )
  const yardsPerGame = (p) => {
    const g = p.stats?.games ?? 0
    return g ? ((p.stats.receivingYards ?? 0) + (p.stats.rushingYards ?? 0)) / g : -1
  }
  const byTeam = (team) =>
    [...skillPlayers].filter((p) => p.team === team).sort((x, y) => yardsPerGame(y) - yardsPerGame(x))[0] ??
    skillPlayers[0]

  const [aId, setAId] = useState(() => byTeam(game.home)?.id ?? null)
  const [bId, setBId] = useState(() => byTeam(game.away)?.id ?? null)

  if (!skillPlayers.length) return null

  const a = skillPlayers.find((p) => p.id === aId) ?? skillPlayers[0]
  const b = skillPlayers.find((p) => p.id === bId) ?? skillPlayers[skillPlayers.length > 1 ? 1 : 0]
  const teamA = getTeam(a.team)
  const teamB = getTeam(b.team)

  const perGame = (p, key) => {
    const games = p.stats?.games
    const v = p.stats?.[key]
    return games > 0 && v != null ? v / games : null
  }

  const rows = COMPARE_ROWS
    .map((r) => ({ ...r, va: perGame(a, r.key), vb: perGame(b, r.key) }))
    // Real zeros on both sides (a receiver's passing line, a runner's
    // targets) are accurate but say nothing — two WRs both throwing for
    // nothing is not a comparison, it's noise crowding out the rows that
    // actually separate them.
    .filter((r) => r.va != null && r.vb != null && (r.va !== 0 || r.vb !== 0))

  const ngsRows = NGS_ROWS
    .map((r) => ({ ...r, va: a.ngs?.[r.key], vb: b.ngs?.[r.key] }))
    .filter((r) => r.va != null && r.vb != null)

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <div className="eyebrow">Any two from this game</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Compare players</h2>
        </div>
      </div>
      <div style={{ padding: 'var(--s4)', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 'var(--s3)' }}>
        <div className="field">
          <label><span>Player A</span></label>
          <select value={a.id} onChange={(e) => setAId(e.target.value)}>
            {skillPlayers.map((p) => <option key={p.id} value={p.id}>{p.team} {p.name} ({p.position})</option>)}
          </select>
        </div>
        <div className="field">
          <label><span>Player B</span></label>
          <select value={b.id} onChange={(e) => setBId(e.target.value)}>
            {skillPlayers.map((p) => <option key={p.id} value={p.id}>{p.team} {p.name} ({p.position})</option>)}
          </select>
        </div>
      </div>

      {a.id === b.id ? (
        <p className="dim" style={{ fontSize: 12, padding: '0 var(--s4) var(--s4)', margin: 0 }}>
          Pick two different players to compare.
        </p>
      ) : (
        <div style={{ padding: '0 var(--s4) var(--s4)' }}>
          {(rows.length > 0 || ngsRows.length > 0) ? (
            <div style={{ display: 'grid', gap: 'var(--s3)' }}>
              {rows.map((r) => (
                <StatBar key={r.label} label={r.label} away={r.va} home={r.vb}
                  awayColor={teamA.primary} homeColor={teamB.primary}
                  format={(v) => v.toFixed(1)} />
              ))}
              {ngsRows.map((r) => (
                <StatBar key={r.label} label={r.label} away={r.va} home={r.vb}
                  awayColor={teamA.primary} homeColor={teamB.primary}
                  format={r.fmt} />
              ))}
            </div>
          ) : (
            <p className="dim" style={{ fontSize: 12, margin: 0 }}>
              No overlapping real stat between these two — likely a rookie or a recent call-up
              with no games on record yet.
            </p>
          )}
          <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
            {a.name} vs {b.name}, {a.stats?.games ?? 0} and {b.stats?.games ?? 0} games respectively
            {a.statsPriorSeason || b.statsPriorSeason
              ? ` (${[a, b].filter((p) => p.statsPriorSeason).map((p) => p.name).join(' and ')}: last season's numbers — no games this season yet)`
              : ''}.
          </p>
        </div>
      )}
    </section>
  )
}

function Caveats({ analysis, game, rosters }) {
  const injured = rosters.players.filter((p) => p.injury && !/active/i.test(p.injury))
  const ruledOut = rosters.players.filter((p) => isRuledOut(p.injury))
  return (
    <section className="panel" style={{ borderColor: 'rgba(242,193,78,0.35)' }}>
      <div className="panel-head">
        <Badge tone="chalk">Read this first</Badge>
        <span className="eyebrow">Why these are the hardest markets</span>
      </div>
      <div style={{ padding: 'var(--s4)' }}>
        <ul className="dim" style={{ fontSize: 12, margin: 0, paddingLeft: '1.1rem', lineHeight: 1.7, maxWidth: '78ch' }}>
          <li>
            <strong style={{ color: 'var(--bone-dim)' }}>Nobody knows who is actually active.</strong>{' '}
            Inactives post ninety minutes before kickoff, well after this week&apos;s official
            injury report — a healthy scratch or a Questionable who doesn&apos;t suit up will
            still show a real-looking edge here, and it is not one.
            {ruledOut.length > 0
              ? ` ${ruledOut.length} player${ruledOut.length === 1 ? ' is' : 's are'} already officially ruled Out this week and ${ruledOut.length === 1 ? 'is' : 'are'} left off these tables entirely — ${ruledOut.length === 1 ? 'his' : 'their'} teammates' touchdown shares are rescaled up to cover it, which is as far as that can honestly go without inventing per-player replacement rates for yardage.`
              : ''}
            {injured.length > ruledOut.length && ` ${injured.length - ruledOut.length} more player${injured.length - ruledOut.length === 1 ? ' is' : 's are'} Questionable or Doubtful and still shown as-is.`}
          </li>
          <li>
            <strong style={{ color: 'var(--bone-dim)' }}>The hold is enormous.</strong>{' '}
            {analysis.devig?.teams
              ? Object.entries(analysis.devig.teams)
                  .filter(([, t]) => t.hold != null)
                  .map(([team, t]) => `${team} ${(t.hold * 100).toFixed(0)}%`)
                  .join(', ') || 'Not measurable on this field.'
              : 'Not measurable without prices.'}{' '}
            A spread carries about 4.5%. That difference has to be overcome before any edge is real.
          </li>
          <li>
            <strong style={{ color: 'var(--bone-dim)' }}>
              {analysis.depthKnown ? 'Touchdowns are rare.' : 'The depth chart is unknown.'}
            </strong>{' '}
            {analysis.depthKnown
              ? 'A player with two scores in four games does not have a 50% share, so observed rates are pulled hard toward a positional average until the sample earns its weight.'
              : 'Nobody has scored yet this season, so there is nothing to rank a depth chart on. Every player at a position is therefore given the same share — the starter and the fourth-stringer alike. That is not a claim that they are equally likely, it is an admission that this cannot yet tell them apart. These numbers become meaningful once a few weeks have been played.'}
          </li>
        </ul>
      </div>
    </section>
  )
}

function Anytime({ analysis, game, entered, onPrice, onClear }) {
  const { anytime, unpriced } = analysis

  if (!analysis.hasPrices) {
    const priced = unpriced.filter((p) => p.manualPrice != null)
    return (
      <section className="panel">
        <div className="panel-head">
          <div>
            <div className="eyebrow">Type in the price your book is showing</div>
            <h2 style={{ fontSize: 'var(--t-base)', marginTop: 4 }}>Anytime touchdown</h2>
          </div>
          {priced.length > 0 && (
            <button className="btn ghost" onClick={onClear}>Clear prices</button>
          )}
        </div>

        <div style={{ padding: 'var(--s3) var(--s4) 0' }}>
          <p className="dim" style={{ fontSize: 12, marginTop: 0, maxWidth: '75ch' }}>
            A probability on its own decides nothing. Enter what FanDuel is offering and the
            EV below is computed against the price you would actually take — vig included,
            because the vig is already in the number you are being offered.
          </p>
        </div>

        <div className="tbl-scroll">
          <table className="tbl responsive">
            <thead>
              <tr>
                <th>Player</th><th>Model</th><th>Your price</th>
                <th>Implied</th><th>Edge</th><th>EV</th><th>Stake</th>
              </tr>
            </thead>
            <tbody>
              {unpriced.map((p) => (
                <tr key={p.id}>
                  <td>
                    <span className="row gap-2">
                      <TeamMark abbr={p.team} size={16} />
                      <span className="team-name">{p.name}</span>
                      <span className="dim">{p.role}</span>
                      {p.injury && !/active/i.test(p.injury) && (
                        <Badge tone="live">{p.injury}</Badge>
                      )}
                    </span>
                  </td>
                  <td className="num" data-label="Model">{fmtPct(p.prob, 1)}</td>
                  <td data-label="Your price">
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="+450"
                      value={entered[normName(p.name)] ?? ''}
                      onChange={(e) => onPrice(normName(p.name), e.target.value.trim())}
                      style={{ width: 84, textAlign: 'right' }}
                      aria-label={`Price for ${p.name}`}
                    />
                  </td>
                  <td className="num dim" data-label="Implied">
                    {p.badPrice
                      ? <span className="neg">not a price</span>
                      : p.impliedProb != null ? fmtPct(p.impliedProb, 1) : '—'}
                  </td>
                  <td
                    className={`num ${p.impliedProb == null ? 'dim' : p.prob > p.impliedProb ? 'pos' : 'neg'}`}
                    data-label="Edge"
                  >
                    {p.impliedProb != null
                      ? `${p.prob > p.impliedProb ? '+' : ''}${((p.prob - p.impliedProb) * 100).toFixed(1)}%`
                      : '—'}
                  </td>
                  <td
                    className={`num ${p.ev == null ? 'dim' : p.implausible ? 'neg' : p.ev > 0 ? 'pos' : 'neg'}`}
                    data-label="EV"
                  >
                    {p.ev == null
                      ? '—'
                      : `${p.ev > 0 ? '+' : ''}${(p.ev * 100).toFixed(1)}%`}
                  </td>
                  <td className="num dim" data-label="Stake">
                    {p.implausible
                      ? <span className="neg" title="Check the model, not the price">check</span>
                      : p.ev != null && p.ev > 0 ? fmtMoney(p.stake) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="dim" style={{ fontSize: 11, padding: 'var(--s3) var(--s4)', margin: 0, maxWidth: '80ch' }}>
          {analysis.depthKnown
            ? 'A positive EV here is only as good as the model behind it, and touchdown props are the weakest thing it does. Anytime markets hold 15-25%, so a genuine edge has to be large to survive.'
            : 'Every player at a position shows the same number because no games have been played, so there is no basis for a depth chart yet. Do not bet these — they are a demonstration of the method, not a read on these players.'}
        </p>
      </section>
    )
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 style={{ fontSize: 'var(--t-base)' }}>Anytime touchdown</h2>
        <span className="eyebrow">Best price · devigged across the field</span>
      </div>
      <div className="tbl-scroll">
        <table className="tbl responsive">
          <thead>
            <tr>
              <th>Player</th><th>Price</th><th>Book</th>
              <th>Model</th><th>Fair</th><th>EV</th><th>Stake</th>
            </tr>
          </thead>
          <tbody>
            {anytime.map((p) => (
              <tr key={p.key}>
                <td>
                  <span className="row gap-2">
                    <TeamMark abbr={p.team} size={16} />
                    <span className="team-name">{p.player}</span>
                    <span className="dim">{p.model.role}</span>
                    {p.model.injury && !/active/i.test(p.model.injury) && (
                      <Badge tone="live">{p.model.injury}</Badge>
                    )}
                  </span>
                </td>
                <td className="num market" data-label="Price">{fmtOdds(p.price)}</td>
                <td className="dim" data-label="Book">{p.book}</td>
                <td className="num" data-label="Model">{fmtPct(p.model.prob, 1)}</td>
                <td className="num dim" data-label="Fair">{fmtPct(p.fair, 1)}</td>
                <td
                  className={`num ${p.ev == null ? 'dim' : p.ev > 0 ? 'pos' : 'neg'}`}
                  data-label="EV"
                >
                  {p.ev == null ? 'n/a' : `${p.ev > 0 ? '+' : ''}${(p.ev * 100).toFixed(1)}%`}
                </td>
                <td className="num dim" data-label="Stake">
                  {p.ev != null && p.ev > 0 ? fmtMoney(p.stake) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {Object.entries(analysis.devig?.teams ?? {}).some(([, t]) => !t.complete) && (
        <p className="dim" style={{ fontSize: 11, padding: 'var(--s3) var(--s4)', margin: 0 }}>
          {Object.entries(analysis.devig.teams)
            .filter(([, t]) => !t.complete)
            .map(([team, t]) => `${team} listed only ${t.players} players`)
            .join('; ')}
          . That is fewer than the market really offers, so the margin cannot be removed from
          those prices and no EV is claimed for them. An edge computed against a price that
          still contains the vig is not an edge.
        </p>
      )}
    </section>
  )
}

function Passing({ analysis, game }) {
  const rows = analysis.passing.filter((p) => !p.modelOnly)
  const modelOnly = analysis.passing.filter((p) => p.modelOnly)

  return (
    <section className="panel">
      <div className="panel-head">
        <h2 style={{ fontSize: 'var(--t-base)' }}>Quarterback passing touchdowns</h2>
        <span className="eyebrow">Poisson on the projected team total</span>
      </div>

      {rows.length > 0 ? (
        <div className="tbl-scroll">
          <table className="tbl responsive">
            <thead>
              <tr>
                <th>Play</th><th>Price</th><th>Book</th>
                <th>Model</th><th>Fair</th><th>EV</th><th>Stake</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p, i) => (
                <tr key={`${p.player}-${p.side}-${p.line}-${i}`}>
                  <td>
                    <span className="row gap-2">
                      <TeamMark abbr={p.team} size={16} />
                      <span className="team-name">{p.player}</span>
                      <span>{p.side === 'over' ? 'o' : 'u'}{p.line}</span>
                    </span>
                  </td>
                  <td className="num market" data-label="Price">{fmtOdds(p.price)}</td>
                  <td className="dim" data-label="Book">{p.book}</td>
                  <td className="num" data-label="Model">{fmtPct(p.modelProb, 1)}</td>
                  <td className="num dim" data-label="Fair">
                    {p.fair != null ? fmtPct(p.fair, 1) : '—'}
                  </td>
                  <td className={`num ${p.ev > 0 ? 'pos' : 'neg'}`} data-label="EV">
                    {p.ev > 0 ? '+' : ''}{(p.ev * 100).toFixed(1)}%
                  </td>
                  <td className="num dim" data-label="Stake">
                    {p.ev > 0 ? fmtMoney(p.stake) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 12, margin: 0 }}>
            No passing touchdown prices returned for this game.
          </p>
        </div>
      )}

      <div style={{ padding: 'var(--s4)', borderTop: '1px solid var(--line)' }}>
        <div className="eyebrow" style={{ marginBottom: 'var(--s2)' }}>Model expectation</div>
        {analysis.passing.map((p) => (
          <div className="row spread-between" key={p.team + p.lambda} style={{ padding: '3px 0' }}>
            <span className="row gap-2">
              <TeamMark abbr={p.team} size={16} />
              <span className="dim">{p.team} passing touchdowns</span>
            </span>
            <span className="mono">{p.lambda?.toFixed(2)}</span>
          </div>
        ))}
        <p className="dim" style={{ fontSize: 11, marginBottom: 0, marginTop: 'var(--s3)' }}>
          Taken from the projected team total, split to the passing share, and treated as
          Poisson. It assumes the starter takes nearly all of them — a quarterback pulled
          early, or a game that turns into a run script, is exactly what this cannot see.
        </p>
      </div>
    </section>
  )
}

/* ---------- Volume markets ---------- */

/**
 * Yardage, receptions and carries.
 *
 * A real per-game rate is used whenever one exists. When it doesn't, a row
 * still appears using a rough positional average instead of refusing
 * outright, clearly marked "Est." so it never reads as this player's own
 * number.
 */
function Volume({ analysis, entered, onPrice }) {
  const linkFor = usePlayerLink()
  const [market, setMarket] = useState('receivingYards')
  const rows = (analysis.volume ?? []).filter((v) => v.market === market)

  if (!analysis.volume?.length) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h2 style={{ fontSize: 'var(--t-base)' }}>Yardage and volume</h2>
          <Badge tone="quiet">Unavailable</Badge>
        </div>
        <p className="dim" style={{ fontSize: 12, padding: 'var(--s4)', margin: 0, maxWidth: '75ch' }}>
          No player on either roster plays a position with an established per-game rate to fall
          back on.{analysis.statsNote ? ` ${analysis.statsNote}` : ''}
        </p>
      </section>
    )
  }

  const anySynthetic = analysis.volume.some((v) => v.synthetic)
  const allSynthetic = analysis.volume.every((v) => v.synthetic)

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <div className="eyebrow">
            {allSynthetic
              ? 'League-average estimate, not these players\u2019 own rates'
              : analysis.usedPriorSeason
                ? `${analysis.statsSeason} rates, scaled to this game`
                : 'This season\u2019s rate, scaled to this game'}
          </div>
          <h2 style={{ fontSize: 'var(--t-base)', marginTop: 4 }}>Yardage and volume</h2>
        </div>
        {allSynthetic ? (
          <Badge tone="quiet">Estimated</Badge>
        ) : analysis.usedPriorSeason ? (
          <Badge tone="chalk">Last season</Badge>
        ) : anySynthetic ? (
          <Badge tone="quiet">Some estimated</Badge>
        ) : null}
      </div>

      <div style={{ padding: 'var(--s3) var(--s4) 0' }}>
        <Segmented
          label="Market"
          value={market}
          onChange={setMarket}
          options={VOLUME_MARKETS
            .filter((m) => analysis.volume.some((v) => v.market === m.key))
            .map((m) => ({ value: m.key, label: m.label.replace(' yards', '').replace('Rush attempts', 'Carries') }))}
        />
      </div>

      <div className="tbl-scroll">
        <table className="tbl responsive">
          <thead>
            <tr>
              <th>Player</th><th>Rate</th><th>Matchup</th><th>Projection</th>
              <th>Line</th><th>Your price</th><th>Over</th><th>EV</th>
            </tr>
          </thead>
          <tbody>
            {rows.sort((a, b) => b.mean - a.mean).map((v) => {
              const lineKey = `${v.market}:${normName(v.player.name)}:line`
              const priceKey = `${v.market}:${normName(v.player.name)}:price`
              const line = Number(entered[lineKey])
              const price = Number(entered[priceKey])
              const hasLine = Number.isFinite(line) && line > 0
              const hasPrice = validPrice(price)
              const outcome = hasLine ? v.over(line) : null
              const ev = outcome && hasPrice ? expectedValue(outcome.win, price, outcome.push) : null
              // Same bar card.js's tierForVolume() already uses for this exact
              // market type (yardage/volume carries far less hold than a
              // touchdown board, so a real edge this large essentially never
              // happens) — an EV past it is almost always a mistyped line or
              // price, not a gift, and is flagged rather than shown as green.
              const implausible = ev != null && ev >= IMPLAUSIBLE_EV

              return (
                <tr key={`${v.market}-${v.player.id}`}>
                  <td>
                    <span className="row gap-2">
                      <TeamMark abbr={v.team} size={16} />
                      <span className="team-name"><PlayerName name={v.player.name} team={v.team} linkFor={linkFor} /></span>
                      <span className="dim">{v.role}</span>
                      {v.synthetic && <Badge tone="quiet" title="League-average estimate, not this player's own rate">Est.</Badge>}
                      {v.injury && !/active/i.test(v.injury) && <Badge tone="live">{v.injury}</Badge>}
                    </span>
                  </td>
                  <td className="num dim" data-label="Rate">
                    <span>{v.synthetic ? `${v.perGame}/g league avg` : `${v.perGame}/g over ${v.games}${v.player.statsPriorSeason ? ' last season' : ''}`}</span>
                    {v.shrinkage && v.shrinkage.weight < 0.9 && (
                      <div
                        style={{ fontSize: 10, marginTop: 2 }}
                        title={`Only ${v.games} game${v.games === 1 ? '' : 's'} of real data — the projection blends this rate ${Math.round(v.shrinkage.weight * 100)}% with his own ${v.perGame}/g and ${Math.round((1 - v.shrinkage.weight) * 100)}% with ${v.shrinkage.ownPrior ? 'his own rate last season' : `the ${v.role} positional rate`} (${v.shrinkage.prior}/g) rather than taking a handful of games at face value.`}
                      >
                        regressed · {Math.round(v.shrinkage.weight * 100)}% own rate
                      </div>
                    )}
                  </td>
                  <td className="num" data-label="Matchup">
                    {v.defense && v.defense.rank != null ? (
                      <span
                        className={v.defense.factor > 1 ? 'pos' : v.defense.factor < 1 ? 'neg' : 'dim'}
                        title={`${v.defense.opponent} has allowed the ${ordinal(v.defense.rank)}-most ${v.market === 'rushingYards' ? 'rushing' : 'receiving'} yards in the league ${v.defense.isPrior ? `last season (${v.defense.season})` : 'this season'}.`}
                      >
                        vs #{v.defense.rank} {v.defense.factor !== 1 ? `×${v.defense.factor}` : ''}
                      </span>
                    ) : (
                      <span className="dim">—</span>
                    )}
                  </td>
                  <td className="num" data-label="Projection">
                    <span>
                      {v.mean} {v.environment !== 1 && <span className="dim">×{v.environment}</span>}
                      {v.gameScript && v.gameScript.factor !== 1 && (
                        <span
                          className="dim"
                          title={`${v.team} is projected to ${v.gameScript.marginForTeam >= 0 ? 'win' : 'trail'} by ${Math.abs(v.gameScript.marginForTeam)} — a general tendency for ${v.gameScript.marginForTeam >= 0 ? 'leading' : 'trailing'} teams to ${v.market === 'rushingYards' || v.market === 'rushingAttempts' ? (v.gameScript.marginForTeam >= 0 ? 'run more' : 'run less') : (v.gameScript.marginForTeam >= 0 ? 'pass less' : 'pass more')}, not a measurement of this team specifically.`}
                        >
                          {' '}×{v.gameScript.factor} script
                        </span>
                      )}
                    </span>
                  </td>
                  <td data-label="Line">
                    <input
                      type="text" inputMode="decimal" placeholder="54.5"
                      value={entered[lineKey] ?? ''}
                      onChange={(e) => onPrice(lineKey, e.target.value.trim())}
                      style={{ width: 70, textAlign: 'right' }}
                      aria-label={`Line for ${v.player.name}`}
                    />
                  </td>
                  <td data-label="Your price">
                    <input
                      type="text" inputMode="numeric" placeholder="-110"
                      value={entered[priceKey] ?? ''}
                      onChange={(e) => onPrice(priceKey, e.target.value.trim())}
                      style={{ width: 76, textAlign: 'right' }}
                      aria-label={`Price for ${v.player.name}`}
                    />
                  </td>
                  <td className="num" data-label="Over">
                    {outcome ? fmtPct(outcome.win, 1) : '—'}
                  </td>
                  <td
                    className={`num ${ev == null ? 'dim' : implausible ? 'neg' : ev > 0 ? 'pos' : 'neg'}`}
                    data-label="EV"
                  >
                    {ev == null ? '—' : implausible
                      ? <span title="An edge this large on a yardage line almost never happens for real — double-check the line and price you typed against the actual sportsbook before trusting this.">check line/price</span>
                      : `${ev > 0 ? '+' : ''}${(ev * 100).toFixed(1)}%`}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {analysis.usedPriorSeason && (
        <p className="dim" style={{ fontSize: 11, padding: 'var(--s3) var(--s4) 0', margin: 0, maxWidth: '80ch' }}>
          <span className="market">No games have been played this season, so these rates are
          from {analysis.statsSeason}.</span> That is real data rather than a guess, but an
          offseason sits between: players changed teams, roles moved, and a rookie has no line
          here at all because he has no history to project from. Treat them as a starting point
          that gets replaced as this season is played.
        </p>
      )}

      {anySynthetic && (
        <p className="dim" style={{ fontSize: 11, padding: 'var(--s3) var(--s4) 0', margin: 0, maxWidth: '80ch' }}>
          <span className="neg">Rows marked &quot;Est.&quot; are a league-average rate for that
          role, not this player&apos;s own numbers</span> — his own per-game data wasn't in the
          bundled season-stats snapshot (usually a rookie or a very recent call-up with no games
          on record yet). Being twenty yards off is the whole bet on a yardage line, so treat
          these as a rough placeholder, not a real edge.
        </p>
      )}

      <p className="dim" style={{ fontSize: 11, padding: 'var(--s3) var(--s4)', margin: 0, maxWidth: '80ch' }}>
        Yardage is modelled with a right-skewed distribution rather than a bell curve, because
        that is how it behaves: a floor at zero and a long tail. How wide that spread is comes
        from real results, not a fixed percentage: graded against every 2025 and 2026
        player-week, a small projection swings proportionally far more than a big one, so a
        15-yard projection is treated as much less certain than an 80-yard one.
        The first multiplier shown next to a projection is how far this game&apos;s expected
        scoring sits from the team&apos;s season average, heavily damped — graded the same way,
        a stronger adjustment made projections less accurate, not more.
        A second &quot;script&quot; multiplier, on rushing markets only, nudges volume up for a
        team projected to lead and down for one projected to trail — a real tendency in how
        teams call plays, kept small and capped. (The matching boost to a trailing team&apos;s
        passing game was removed: against real results it added error.)
        A &quot;regressed&quot; note under the rate means only a handful of real games back it —
        the projection pulls toward this role&apos;s typical rate (or, for receiving markets,
        the player&apos;s own rate last season) until the sample grows, instead of letting one
        unusually big or quiet game become next week&apos;s number outright.
        A line showing &quot;check line/price&quot; instead of an EV number isn&apos;t a bigger
        edge — a real sportsbook mispricing a yardage line by that much essentially never happens,
        so an EV this large almost always means the line or price typed in doesn&apos;t match what
        the book actually posted. Double-check both before trusting it.
      </p>
    </section>
  )
}

/* ---------- First quarter ---------- */

function FirstQuarter({ analysis, game, entered, onPrice }) {
  const q = analysis.firstQuarter
  if (!q) return null

  const lineKey = 'q1:total:line'
  const priceKey = 'q1:total:price'
  const line = Number(entered[lineKey])
  const price = Number(entered[priceKey])
  const hasLine = Number.isFinite(line) && line > 0
  const over = hasLine ? q.overTotal(line) : null
  const push = hasLine ? q.pushTotal(line) : 0
  const ev = over != null && validPrice(price) ? expectedValue(over, price, push) : null

  const shutout = (q.totalDist[0] ?? 0)

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <div className="eyebrow">Team level only</div>
          <h2 style={{ fontSize: 'var(--t-base)', marginTop: 4 }}>First quarter</h2>
        </div>
        <span className="eyebrow">{q.totalMean} projected</span>
      </div>

      <div style={{ padding: 'var(--s4)' }}>
        <div className="row spread-between" style={{ padding: '3px 0' }}>
          <span className="row gap-2"><TeamMark abbr={game.away} size={16} /><span className="dim">{game.away}</span></span>
          <span className="mono">{q.awayMean}</span>
        </div>
        <div className="row spread-between" style={{ padding: '3px 0' }}>
          <span className="row gap-2"><TeamMark abbr={game.home} size={16} /><span className="dim">{game.home}</span></span>
          <span className="mono">{q.homeMean}</span>
        </div>
        <div className="row spread-between" style={{ padding: '3px 0' }}>
          <span className="dim">Scoreless first quarter</span>
          <span className="mono">{fmtPct(shutout, 1)}</span>
        </div>

        <div className="perf" />

        <div className="row gap-2" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="field">
            <label><span>1Q total line</span></label>
            <input
              type="text" inputMode="decimal" placeholder="9.5"
              value={entered[lineKey] ?? ''}
              onChange={(e) => onPrice(lineKey, e.target.value.trim())}
              style={{ width: 80, textAlign: 'right' }}
            />
          </div>
          <div className="field">
            <label><span>Price</span></label>
            <input
              type="text" inputMode="numeric" placeholder="-115"
              value={entered[priceKey] ?? ''}
              onChange={(e) => onPrice(priceKey, e.target.value.trim())}
              style={{ width: 88, textAlign: 'right' }}
            />
          </div>
          <div>
            <div className="eyebrow">Over</div>
            <div className="mono" style={{ fontSize: 'var(--t-lg)' }}>
              {over != null ? fmtPct(over, 1) : '—'}
            </div>
          </div>
          <div>
            <div className="eyebrow">EV</div>
            <div className={`mono ${ev == null ? 'dim' : ev > 0 ? 'pos' : 'neg'}`} style={{ fontSize: 'var(--t-lg)' }}>
              {ev == null ? '—' : `${ev > 0 ? '+' : ''}${(ev * 100).toFixed(1)}%`}
            </div>
          </div>
        </div>

        <p className="dim" style={{ fontSize: 11, marginBottom: 0, marginTop: 'var(--s3)', maxWidth: '80ch' }}>
          A quarter&apos;s points land on 0, 3, 7, 10 — never 1, 2, 4 or 5 — so this is built
          from scoring events rather than a smooth curve. First-quarter PLAYER props are not
          offered: they need drive and snap data this app does not have, and deriving them from
          a full-game rate would assume usage is spread evenly through a game, which it is not.
        </p>
      </div>
    </section>
  )
}
