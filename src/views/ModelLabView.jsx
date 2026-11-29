import { useMemo, useState } from 'react'
import TeamMark from '../components/TeamMark.jsx'
import { Slider, Segmented, Badge } from '../components/Controls.jsx'
import { useStore } from '../lib/store.jsx'
import { PRESETS, presetFor } from '../lib/model.js'
import { americanToDecimal } from '../lib/odds.js'
import { buildBackup, downloadBackup, restoreBackup, readBackupFile } from '../lib/backup.js'
import { fmtSigned, fmtSpread, fmtMoney, fmtKickoff, fmtPct, fmtAge } from '../lib/format.js'
import { href } from '../lib/router.js'
import { runBacktest, calibrationBuckets } from '../lib/backtest.js'
import { dataSources } from '../lib/freshness.js'
import { SEASON_2025 } from '../data/season2025.js'
import PLAYER_STATS_META from '../data/generated/player-stats-meta.json'
import ratingsFile from '../data/generated/ratings.json'

/**
 * Model Lab.
 *
 * Two questions decide almost everything: how picky should the card be, and
 * how much should a play risk. Those get plain language and sit at the top.
 * The model internals — Elo conversion, margin sigma, home field, rest — are
 * real controls, but they are for refitting the model rather than for using
 * the app, so they live behind a toggle and stay shut by default.
 */
export default function ModelLabView({ data }) {
  const { settings, oddsKey, dispatch } = useStore()
  const [keyDraft, setKeyDraft] = useState(oddsKey || '')
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [backupNote, setBackupNote] = useState(null)
  const set = (key) => (value) => dispatch({ type: 'setting', key, value })

  const active = presetFor(settings)
  const backtest = useMemo(() => runBacktest(SEASON_2025.results, {}, settings), [settings])
  const buckets = useMemo(() => calibrationBuckets(backtest.games), [backtest.games])

  // The same replay, but against this season's own real results as they're
  // actually played — not a fixed historical sample. Unlike the 2025
  // backtest above, this starts every team from its real opening rating
  // (the bundled ratings.json this season began from), so there's no
  // neutral-prior caveat to carry. It grows and can move week to week as
  // more real games finish; nothing here is re-fit to its own past output,
  // it is just re-run on more input.
  const liveBacktest = useMemo(
    () => runBacktest(data.seasonResults ?? [], ratingsFile.ratings, settings),
    [data.seasonResults, settings]
  )
  const liveBuckets = useMemo(() => calibrationBuckets(liveBacktest.games), [liveBacktest.games])

  const qualified = useMemo(
    () => data.board.filter((p) => p.ev >= settings.minEdge),
    [data.board, settings.minEdge]
  )
  const exposure = qualified.reduce((s, p) => s + p.stake, 0)

  const applyPreset = (preset) => {
    for (const [k, v] of Object.entries(preset.settings)) {
      dispatch({ type: 'setting', key: k, value: v })
    }
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <div className="eyebrow">How the card behaves</div>
          <h1 className="page-title">Model lab</h1>
        </div>
        <button className="btn" onClick={() => dispatch({ type: 'resetSettings' })}>
          Reset everything
        </button>
      </header>

      <section className="panel" style={{ marginBottom: 'var(--s4)' }}>
        <div className="panel-head">
          <div>
            <div className="eyebrow">Start here</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Pick a style</h2>
          </div>
          {active ? <Badge tone="chalk">{active.label}</Badge> : <Badge tone="quiet">Custom</Badge>}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))' }}>
          {PRESETS.map((p, i) => {
            const on = active?.key === p.key
            return (
              <button
                key={p.key}
                onClick={() => applyPreset(p)}
                style={{
                  textAlign: 'left',
                  padding: 'var(--s4)',
                  borderRight: i < PRESETS.length - 1 ? '1px solid var(--line)' : 'none',
                  background: on ? 'var(--slab-hi)' : 'transparent'
                }}
              >
                <div
                  className="team-name"
                  style={{ fontSize: 'var(--t-lg)', color: on ? 'var(--gold)' : 'var(--bone)' }}
                >
                  {p.label}
                </div>
                <p className="dim" style={{ fontSize: 12, margin: '6px 0 0' }}>{p.blurb}</p>
              </button>
            )
          })}
        </div>
      </section>

      <section className="panel" style={{ marginBottom: 'var(--s4)' }}>
        <div className="panel-head">
          <div>
            <div className="eyebrow">Sportsbook prices</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>
              {data.pricesSource === 'simulated' ? 'Using simulated prices' : data.pricesSource === 'nflverse' ? 'Using posted lines (nflverse)' : 'Live prices connected'}
            </h2>
          </div>
          {data.pricesSource === 'simulated'
            ? <Badge tone="quiet">Simulated</Badge>
            : data.pricesSource === 'nflverse' ? <Badge tone="quiet">Posted lines</Badge>
            : <Badge tone="edge">Live</Badge>}
        </div>

        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 12, marginTop: 0, maxWidth: '75ch' }}>
            {data.pricesSource === 'nflverse' ? (
              <>
                No odds key is set, so every EV and edge is computed against the real lines nflverse posts
                for upcoming games ({data.oddsMeta?.matched ?? 0} on this slate), refreshed daily: one consensus
                price per game, not every book, and not live. Games without a posted line yet have no prices.
                A free key from{' '}
                <a href="https://the-odds-api.com" target="_blank" rel="noreferrer"
                   style={{ color: 'var(--gold)' }}>the-odds-api.com</a>{' '}
                adds live prices from every book.
              </>
            ) : data.simulatedPrices ? (
              <>
                Every EV, stake and edge in this app is currently computed against prices
                the app generated itself. They are coherent, but they are not real, so the
                numbers test the method rather than the market. A free key from{' '}
                <a href="https://the-odds-api.com" target="_blank" rel="noreferrer"
                   style={{ color: 'var(--gold)' }}>the-odds-api.com</a>{' '}
                replaces them with real books.
              </>
            ) : (
              <>
                Prices are live.{' '}
                {data.oddsMeta?.matched != null && `${data.oddsMeta.matched} games matched. `}
                {data.oddsMeta?.quota?.remaining != null &&
                  `${data.oddsMeta.quota.remaining} API requests left this period.`}
              </>
            )}
          </p>

          <div className="row gap-2" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="field grow" style={{ minWidth: 240 }}>
              <label><span>API key</span></label>
              <input
                type="password"
                autoComplete="off"
                spellCheck="false"
                placeholder="Paste your key"
                value={keyDraft}
                onChange={(e) => setKeyDraft(e.target.value.trim())}
              />
            </div>
            <button
              className="btn primary"
              onClick={() => dispatch({ type: 'setOddsKey', key: keyDraft })}
              disabled={keyDraft === (oddsKey || '')}
            >
              {oddsKey ? 'Update' : 'Connect'}
            </button>
            {oddsKey && (
              <button
                className="btn"
                onClick={() => { setKeyDraft(''); dispatch({ type: 'setOddsKey', key: '' }) }}
              >
                Disconnect
              </button>
            )}
          </div>

          <p className="dim" style={{ fontSize: 11, marginBottom: 0, marginTop: 'var(--s3)' }}>
            The key is stored in this browser only. It is never committed to the repo and
            never sent anywhere except The Odds API — which is why it is entered here rather
            than built into the site, where every visitor could read it.
          </p>
        </div>
      </section>

      <section className="panel" style={{ marginBottom: 'var(--s4)' }}>
        <div className="panel-head">
          <div>
            <div className="eyebrow">Real per-player yardage rates</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>
              {PLAYER_STATS_META.latestSeason ? `Season stats bundled (${PLAYER_STATS_META.latestSeason})` : 'Season stats bundled'}
            </h2>
          </div>
          <Badge tone="edge">Automatic</Badge>
        </div>

        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 12, marginTop: 0, maxWidth: '75ch' }}>
            Receiving and rushing yardage props are priced against each player's own real
            per-game rate, not a league average, whenever one is available. That data comes
            from <a href="https://github.com/nflverse/nflverse-data" target="_blank" rel="noreferrer"
                     style={{ color: 'var(--gold)' }}>nflverse</a>'s public play-by-play stats
            and ships with the app itself, refreshed on its own schedule — there is nothing to
            configure here. A player still falls back to a positional estimate when he has no
            games on record yet (a rookie, or a very recent call-up).
          </p>
        </div>
      </section>

      <DataSourcesPanel />

      <div
        style={{
          display: 'grid',
          gap: 'var(--s4)',
          gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
          marginBottom: 'var(--s4)'
        }}
      >
        <section className="panel">
          <div className="panel-head">
            <h2 style={{ fontSize: 'var(--t-base)' }}>How picky is the card?</h2>
          </div>
          <div style={{ padding: 'var(--s4)' }}>
            <Slider
              label="Minimum edge before a play counts"
              value={settings.minEdge}
              min={0} max={0.1} step={0.005}
              onChange={set('minEdge')}
              display={`${(settings.minEdge * 100).toFixed(1)}%`}
            />
            <p className="dim" style={{ fontSize: 12, marginBottom: 0, marginTop: 'var(--s3)' }}>
              {settings.minEdge <= 0.01
                ? 'Very low. Almost any disagreement becomes a play, including ones that are just noise in the ratings.'
                : settings.minEdge >= 0.04
                  ? 'High. Only clear disagreements get through, so expect quiet days — which is usually the correct answer.'
                  : 'A sensible bar. Small edges are ignored because they are mostly rounding error.'}
            </p>
            <div className="perf" />
            <div className="row spread-between">
              <span className="eyebrow">Plays right now</span>
              <span className="mono" style={{ fontSize: 'var(--t-lg)', color: 'var(--bone)' }}>
                {qualified.length}
              </span>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <h2 style={{ fontSize: 'var(--t-base)' }}>How much do you risk?</h2>
            <span className="eyebrow">Kelly</span>
          </div>
          <div style={{ padding: 'var(--s4)' }}>
            <Slider
              label="Kelly fraction"
              value={settings.kellyFraction}
              min={0.05} max={1} step={0.05}
              onChange={set('kellyFraction')}
              display={`${settings.kellyFraction.toFixed(2)}x`}
            />
            <p className="dim" style={{ fontSize: 12, marginBottom: 0, marginTop: 'var(--s3)' }}>
              {kellyBlurb(settings.kellyFraction)}
            </p>

            <div className="perf" />

            <div className="field">
              <label><span>Bankroll</span></label>
              <input
                type="number" min="1" step="50"
                value={settings.bankroll}
                onChange={(e) => set('bankroll')(Number(e.target.value))}
              />
            </div>

            <div className="perf" />

            <div className="row spread-between" style={{ marginBottom: 4 }}>
              <span className="eyebrow">A typical 55% play at -110</span>
              <span className="mono" style={{ color: 'var(--bone)' }}>
                {fmtMoney(exampleStake(settings))}
              </span>
            </div>
            <div className="row spread-between">
              <span className="eyebrow">Total at risk today</span>
              <span className="mono" style={{ color: 'var(--bone)' }}>
                {fmtMoney(exposure)}{' '}
                <span className="dim">({((exposure / settings.bankroll) * 100).toFixed(1)}%)</span>
              </span>
            </div>
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginBottom: 'var(--s5)' }}>
        <button
          className="panel-head"
          style={{ width: '100%', cursor: 'pointer' }}
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          <div style={{ textAlign: 'left' }}>
            <div className="eyebrow">For refitting the model, not for using the app</div>
            <h2 style={{ fontSize: 'var(--t-base)', marginTop: 4 }}>Model internals</h2>
          </div>
          <span className="mono dim" style={{ fontSize: 12 }}>
            {showAdvanced ? 'Hide' : 'Show'}
          </span>
        </button>

        {showAdvanced && (
          <div style={{ padding: 'var(--s4)', display: 'grid', gap: 'var(--s5)' }}>
            <p className="dim" style={{ fontSize: 12, margin: 0, maxWidth: '75ch' }}>
              These are the assumptions the projections rest on. They are worth changing only if
              you have data saying the current value is wrong — moving them to produce more plays
              does not create edges, it just lowers the evidence needed to claim one.
            </p>

            <div style={{ display: 'grid', gap: 'var(--s4)', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
              <Explained title="Home field advantage" note="Points added to the home side. Post-2020 the NFL has run about 1.5 to 2.0.">
                <Slider label="Home field" value={settings.homeField} min={0} max={4} step={0.1}
                        onChange={set('homeField')} display={`${settings.homeField.toFixed(1)} pts`} />
              </Explained>

              <Explained title="Rating scale" note="How many Elo points equal one point of spread. Lower makes the model more opinionated.">
                <Slider label="Elo per point" value={settings.eloPerPoint} min={15} max={35} step={1}
                        onChange={set('eloPerPoint')} display={settings.eloPerPoint} />
              </Explained>

              <Explained title="Margin spread" note="How much NFL results scatter around the projection. About 13.2 historically. Lowering it invents confidence.">
                <Slider label="Margin std dev" value={settings.marginSigma} min={10} max={16} step={0.1}
                        onChange={set('marginSigma')} display={settings.marginSigma.toFixed(1)} />
              </Explained>

              <Explained title="Rest" note="Points per extra day of rest over the opponent.">
                <Slider label="Rest per day" value={settings.restPointsPerDay} min={0} max={0.5} step={0.01}
                        onChange={set('restPointsPerDay')} display={`${settings.restPointsPerDay.toFixed(2)} pts`} />
              </Explained>

              <Explained title="Preseason shrink" note="How far preseason projections are pulled toward a pick'em. Starters play a handful of snaps, so the model deliberately distrusts itself. Drop this to 0 once the regular season starts.">
                <Slider label="Preseason shrink" value={settings.preseasonShrink} min={0} max={0.9} step={0.05}
                        onChange={set('preseasonShrink')} display={`${Math.round(settings.preseasonShrink * 100)}%`} />
              </Explained>

              <Explained title="Vig removal" note={DEVIG_NOTES[settings.devigMethod]}>
                <Segmented
                  label="Devig method"
                  value={settings.devigMethod}
                  onChange={set('devigMethod')}
                  options={[
                    { value: 'multiplicative', label: 'Mult' },
                    { value: 'additive', label: 'Add' },
                    { value: 'power', label: 'Power' },
                    { value: 'shin', label: 'Shin' }
                  ]}
                />
              </Explained>
            </div>
          </div>
        )}
      </section>

      <section className="panel" style={{ marginBottom: 'var(--s4)' }}>
        <div className="panel-head">
          <div>
            <div className="eyebrow">Your record lives in this browser only</div>
            <h2 style={{ fontSize: 'var(--t-base)', marginTop: 4 }}>Backup</h2>
          </div>
          <span className="eyebrow">{buildBackup().summary.lockedCards} cards saved</span>
        </div>
        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 12, marginTop: 0, maxWidth: '75ch' }}>
            Locked cards and graded results are stored in this browser and nowhere else.
            Clearing site data or switching device loses them, and a season of grading is the
            only evidence you will ever have about whether the model works. The export leaves
            your API key out on purpose.
          </p>
          <div className="row gap-2" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              className="btn"
              onClick={() => {
                const summary = downloadBackup()
                setBackupNote(`Exported ${summary.lockedCards} cards, ${summary.plays} plays.`)
              }}
            >
              Export
            </button>
            <label className="btn" style={{ cursor: 'pointer' }}>
              Import
              <input
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  try {
                    const parsed = await readBackupFile(file)
                    const report = restoreBackup(parsed)
                    setBackupNote(`Imported. Now holding ${report.lockedCards} cards — reload to see them.`)
                  } catch (err) {
                    setBackupNote(err.message)
                  }
                  e.target.value = ''
                }}
              />
            </label>
            {backupNote && <span className="dim mono" style={{ fontSize: 11 }}>{backupNote}</span>}
          </div>
        </div>
      </section>

      <div style={{ display: 'grid', gap: 'var(--s4)' }}>
        <section className="panel">
          <div className="panel-head">
            <h2 style={{ fontSize: 'var(--t-base)' }}>Projections vs market</h2>
            <span className="eyebrow">Home spread</span>
          </div>
          <div className="tbl-scroll" style={{ maxHeight: 520, overflowY: 'auto' }}>
            <table className="tbl">
              <thead><tr>
                <th style={{ textAlign: 'left' }}>Game</th>
                <th className="hide-sm">Kick</th>
                <th>Market</th><th>Model</th><th>Diff</th>
                <th className="hide-sm">Total</th>
              </tr></thead>
              <tbody>
                {data.games.filter((g) => g.projection && g.market).map((g) => {
                  const mkt = g.market.consensus.spreadHome
                  const mdl = g.projection.modelSpreadHome
                  const diff = mkt - mdl
                  return (
                    <tr key={g.id}>
                      <td style={{ textAlign: 'left' }}>
                        <a className="row gap-2" href={href(`game/${g.id}`)}>
                          <span className="mono" style={{ fontSize: 11 }}>{g.away} @ {g.home}</span>
                        </a>
                      </td>
                      <td className="num dim hide-sm">{fmtKickoff(g.kickoff)}</td>
                      <td className="num market">{fmtSpread(mkt)}</td>
                      <td className="num model">{fmtSpread(Math.round(mdl * 10) / 10)}</td>
                      <td className={`num ${Math.abs(diff) >= 1 ? (diff > 0 ? 'pos' : 'neg') : 'dim'}`}>
                        {fmtSigned(diff)}
                      </td>
                      <td className="num dim hide-sm">{g.projection.total.toFixed(1)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      <section className="panel" style={{ marginTop: 'var(--s4)' }}>
        <div className="panel-head">
          <div>
            <div className="eyebrow">Backtest · real 2025 results</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Did the model's pregame number match what happened?</h2>
          </div>
          <Badge tone="quiet">{backtest.games.length} games</Badge>
        </div>
        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 12, marginTop: 0, maxWidth: '75ch' }}>
            Every real, finished game currently bundled in this app — the 2025 Week 18 slate and the
            full 2025 postseason, {backtest.games.length} games in total — replayed through this
            exact model with the current settings. Each game is projected from only what was true
            before it kicked off, then its real result updates the ratings for the next one; nothing
            here has ever seen a game's own score before predicting it, and running it again produces
            the identical numbers below. There is no bundled result from earlier in the 2025 season,
            so every team starts this replay from a neutral rating rather than its real opening
            strength — treat the first game or two each team plays here as the model knowing the
            least about it, same as a real new season would.
          </p>

          {backtest.metrics ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--s3)', margin: 'var(--s4) 0' }}>
                <Stat label="Winner accuracy" value={fmtPct(backtest.metrics.accuracy)} />
                <Stat label="Brier score" value={backtest.metrics.brier.toFixed(3)} sub="lower is better · 0.25 = coin flip" />
                <Stat label="Margin error (avg)" value={`${backtest.metrics.marginMae.toFixed(1)} pts`} />
                <Stat label="Total error (avg)" value={`${backtest.metrics.totalMae.toFixed(1)} pts`} />
              </div>

              <div className="tbl-scroll">
                <table className="tbl">
                  <thead><tr>
                    <th style={{ textAlign: 'left' }}>Model said home win %</th>
                    <th>Games</th><th>Actual home win rate</th>
                  </tr></thead>
                  <tbody>
                    {buckets.map((b) => (
                      <tr key={b.lo}>
                        <td style={{ textAlign: 'left' }} className="mono">{fmtPct(b.lo)}–{fmtPct(b.hi)}</td>
                        <td className="num dim">{b.n}</td>
                        <td className="num">{fmtPct(b.actualWinRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
                A well-calibrated model's actual win rate tracks its own predicted range in every row.
                With only {backtest.metrics.n} scored games each bucket is thin — read this as a direction,
                not a verdict, until more real seasons are bundled.
              </p>
            </>
          ) : (
            <p className="dim" style={{ fontSize: 12 }}>No scoreable games in the bundled result set.</p>
          )}

          <div className="tbl-scroll" style={{ maxHeight: 320, overflowY: 'auto', marginTop: 'var(--s4)' }}>
            <table className="tbl">
              <thead><tr>
                <th style={{ textAlign: 'left' }}>Game</th>
                <th className="hide-sm">Round</th>
                <th>Model margin</th><th>Actual margin</th><th>Win %</th><th>Correct</th>
              </tr></thead>
              <tbody>
                {backtest.games.map((g) => (
                  <tr key={g.gameId}>
                    <td style={{ textAlign: 'left', fontSize: 11 }} className="mono">{g.away} @ {g.home}</td>
                    <td className="dim hide-sm" style={{ fontSize: 11 }}>{g.round}</td>
                    <td className="num model">{fmtSigned(g.predictedMargin)}</td>
                    <td className="num">{fmtSigned(g.actualMargin)}</td>
                    <td className="num dim">{fmtPct(g.predictedHomeWinProb)}</td>
                    <td className="num">
                      {g.correctWinner === null ? <span className="dim">—</span>
                        : g.correctWinner ? <span className="pos">✓</span> : <span className="neg">✗</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="panel" style={{ marginTop: 'var(--s4)' }}>
        <div className="panel-head">
          <div>
            <div className="eyebrow">Backtest · {data.season} season, live</div>
            <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Is the model still tracking reality this season?</h2>
          </div>
          <Badge tone="quiet">{liveBacktest.games.length} games</Badge>
        </div>
        <div style={{ padding: 'var(--s4)' }}>
          <p className="dim" style={{ fontSize: 12, marginTop: 0, maxWidth: '75ch' }}>
            The same replay as the 2025 backtest above, run instead against every real game this
            season has actually finished so far — fetched live, not a fixed sample. Unlike that one,
            every team here starts from its real opening rating (built from {ratingsFile.basis}), so
            there is no neutral-prior caveat. This is the ongoing answer to whether the model is
            still calibrated as the season unfolds, not just a one-time historical check: it grows
            and can move week to week as more games are played, and nothing here is re-fit to its own
            past results — it is only ever re-run on more real input.
          </p>

          {liveBacktest.metrics ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: 'var(--s3)', margin: 'var(--s4) 0' }}>
                <Stat label="Winner accuracy" value={fmtPct(liveBacktest.metrics.accuracy)} />
                <Stat label="Brier score" value={liveBacktest.metrics.brier.toFixed(3)} sub="lower is better · 0.25 = coin flip" />
                <Stat label="Margin error (avg)" value={`${liveBacktest.metrics.marginMae.toFixed(1)} pts`} />
                <Stat label="Total error (avg)" value={`${liveBacktest.metrics.totalMae.toFixed(1)} pts`} />
              </div>

              <div className="tbl-scroll">
                <table className="tbl">
                  <thead><tr>
                    <th style={{ textAlign: 'left' }}>Model said home win %</th>
                    <th>Games</th><th>Actual home win rate</th>
                  </tr></thead>
                  <tbody>
                    {liveBuckets.map((b) => (
                      <tr key={b.lo}>
                        <td style={{ textAlign: 'left' }} className="mono">{fmtPct(b.lo)}–{fmtPct(b.hi)}</td>
                        <td className="num dim">{b.n}</td>
                        <td className="num">{fmtPct(b.actualWinRate)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="dim" style={{ fontSize: 11, marginTop: 'var(--s3)', marginBottom: 0 }}>
                Early in a season this sample is small — read every row here as a direction, not a
                verdict, until more weeks are played. Compare these numbers against the 2025 backtest
                above over time: a real, sustained gap between the two is the actual signal this panel
                exists to catch.
              </p>
            </>
          ) : (
            <p className="dim" style={{ fontSize: 12 }}>
              No finished games yet this season to measure the model against.
            </p>
          )}
        </div>
      </section>

      <section className="panel" style={{ marginTop: 'var(--s4)', padding: 'var(--s5)' }}>
        <h2 style={{ fontSize: 'var(--t-base)', marginBottom: 'var(--s3)' }}>How the ratings were built</h2>
        <p className="dim" style={{ fontSize: 13, margin: 0, maxWidth: '70ch' }}>
          Each team&apos;s 2025 win percentage maps onto a {data.ratingsMeta.method.winPctScale}-point Elo range,
          plus {data.ratingsMeta.method.playoffWinBonus} points per postseason win and{' '}
          {data.ratingsMeta.method.titleBonus} for the title. That figure is then regressed{' '}
          {Math.round(data.ratingsMeta.method.offseasonRegression * 100)}% toward 1500, because rosters turn
          over and last season predicts less than it feels like it should. The resulting
          ratings are listed under{' '}
          <a href={href('teams?view=power')} style={{ color: 'var(--gold)' }}>Teams &rarr; Power</a>.
        </p>
        <p className="dim" style={{ fontSize: 12, marginBottom: 0, marginTop: 'var(--s3)' }}>
          {data.ratingsMeta.note}
        </p>
      </section>
    </div>
  )
}

function kellyBlurb(f) {
  if (f <= 0.15) return 'Very cautious. Roughly a sixth of what the maths calls optimal, which is sensible when the model\u2019s probabilities are themselves estimates.'
  if (f <= 0.3) return 'Quarter Kelly, the common default. Gives up some growth to survive a bad run, which is the trade almost everyone should take.'
  if (f <= 0.6) return 'Half Kelly. Noticeably bigger stakes and noticeably deeper losing streaks.'
  return 'Near full Kelly. Only correct if the model\u2019s probabilities are exactly right, and they are not. Expect brutal swings.'
}

/** Concrete example so the slider has a real number attached to it. */
function exampleStake(s) {
  const p = 0.55
  const b = americanToDecimal(-110) - 1
  const f = Math.max(0, (p * b - (1 - p)) / b)
  return f * s.kellyFraction * (s.bankroll || 0)
}

const DEVIG_NOTES = {
  multiplicative: 'Scales all outcomes equally. Fast, and slightly too kind to favourites.',
  additive: 'Subtracts the margin evenly. Distorts longshots least at short prices.',
  power: 'Solves an exponent so probabilities sum to one. Handles longshot bias.',
  shin: 'Models the book\u2019s exposure to informed money. Usually closest to the true close.'
}

const FRESHNESS_TONE = { ok: 'edge', aging: 'chalk', stale: 'live', unknown: 'quiet' }
const FRESHNESS_LABEL = { ok: 'Current', aging: 'Aging', stale: 'Stale', unknown: 'Unknown' }

/**
 * How old each real, bundled data source actually is right now (see
 * freshness.js) — not a claim that everything is fine, a readout that
 * lets a visitor check for themselves.
 */
function DataSourcesPanel() {
  const rows = useMemo(() => dataSources(), [])
  const worst = rows.some((r) => r.level === 'stale') ? 'stale' : rows.some((r) => r.level === 'aging') ? 'aging' : 'ok'

  return (
    <section className="panel" style={{ marginBottom: 'var(--s4)' }}>
      <div className="panel-head">
        <div>
          <div className="eyebrow">Where every number comes from</div>
          <h2 style={{ fontSize: 'var(--t-lg)', marginTop: 4 }}>Data freshness</h2>
        </div>
        <Badge tone={FRESHNESS_TONE[worst]}>
          {worst === 'ok' ? 'All current' : worst === 'aging' ? 'Some aging' : 'Some stale'}
        </Badge>
      </div>
      <div className="tbl-scroll">
        <table className="tbl">
          <thead><tr>
            <th style={{ textAlign: 'left' }}>Source</th>
            <th className="hide-sm">Covers</th>
            <th>Last updated</th>
            <th>Status</th>
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td style={{ textAlign: 'left' }}>{r.label}</td>
                <td className="dim hide-sm">{r.extra ?? '—'}</td>
                <td className="num dim">{r.generatedAt ? fmtAge(r.generatedAt) : 'unknown'}</td>
                <td className="num"><Badge tone={FRESHNESS_TONE[r.level]}>{FRESHNESS_LABEL[r.level]}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dim" style={{ fontSize: 11, padding: '0 var(--s4) var(--s4)', margin: 0, maxWidth: '75ch' }}>
        Each source is judged against its own real refresh schedule, not one blanket number — an
        injury report and Next Gen Stats go stale at very different rates. "Aging" means the usual
        schedule was missed once; "Stale" means it was missed more than once and is worth checking.
      </p>
    </section>
  )
}

function Stat({ label, value, sub }) {
  return (
    <div style={{ padding: 'var(--s3)', border: '1px solid var(--line)', borderRadius: 'var(--r-md)' }}>
      <div className="eyebrow" style={{ marginBottom: 4 }}>{label}</div>
      <div style={{ fontFamily: 'var(--font-display)', fontWeight: 800, fontSize: 'var(--t-xl)' }}>{value}</div>
      {sub && <div className="dim mono" style={{ fontSize: 11 }}>{sub}</div>}
    </div>
  )
}

function Explained({ title, note, children }) {
  return (
    <div>
      <div className="team-name" style={{ fontSize: 'var(--t-base)', marginBottom: 2 }}>{title}</div>
      <p className="dim" style={{ fontSize: 11, margin: '0 0 var(--s3)', lineHeight: 1.5 }}>{note}</p>
      {children}
    </div>
  )
}
