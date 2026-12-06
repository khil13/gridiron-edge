/**
 * pickCase.js — the case for a model pick and how it could fail, from facts
 * the app already has: the projection and each adjustment in it, the
 * second (EPA) model, the record of leans this size against closing lines
 * since 2010, the official injury report, the forecast and line movement.
 *
 * Every bullet is built from a number on hand; when a fact is missing its
 * bullet is left out. Nothing here changes the pick or its probability —
 * this explains them. "Evidence" is what supports the side; "risks" are
 * real reasons it could lose or the number could be wrong, and the first
 * risk is always how often a pick at this probability loses anyway.
 */

import { leanRecord, BREAK_EVEN } from './leanRecord.js'

const pct = (p) => `${Math.round(p * 100)}%`
const pts = (n) => `${Math.abs(n).toFixed(1)}`
const signed = (n) => (n > 0 ? `+${n}` : `${n}`)

/** Positions whose absence moves a game most, in the order they're named. */
const KEY_POSITIONS = ['QB', 'WR', 'RB', 'TE', 'T', 'LT', 'RT', 'CB', 'DE', 'LB', 'S', 'G', 'C', 'DT']
const keyRank = (p) => { const i = KEY_POSITIONS.indexOf(p); return i < 0 ? 99 : i }

function injuryLine(team, list) {
  const out = (list ?? []).filter((p) => p.status === 'Out' || p.status === 'Doubtful')
  const q = (list ?? []).filter((p) => p.status === 'Questionable')
  if (!out.length && !q.length) return null
  const named = [...out, ...q].sort((a, b) => keyRank(a.position) - keyRank(b.position)).slice(0, 3)
    .map((p) => `${p.name} (${p.position}, ${p.status})`)
  return { team, out: out.length, q: q.length, named }
}

/**
 * @param {object} pick  a gamePredictions() pick
 * @param {object} ctx
 * @param {object} ctx.game        { home, away }
 * @param {object} ctx.projection  { margin, total, qbOut, divisional, weather, rest }
 * @param {object} [ctx.agreement] combineProjections() result
 * @param {object} [ctx.confidence] { level, factors }
 * @param {object} [ctx.injuries]  { [team]: [{ name, position, status }] } — this week's report only
 * @param {object} [ctx.forecast]  { windMph, maxGustMph, precipIn, snowIn }
 * @param {number} [ctx.daysToKickoff]
 * @param {object} [ctx.lineMove]  { openSpreadHome, spreadHome, openTotal, total }
 * @param {Function} [ctx.recordFor] (market, edge) => leanRecord()
 * @returns {{ evidence: string[], risks: string[] }}
 */
export function pickCase(pick, ctx) {
  const evidence = []
  const risks = []
  const { game, projection: proj } = ctx
  if (!pick || !proj) return { evidence, risks }
  const recordFor = ctx.recordFor ?? ((m, e) => leanRecord(m, e))
  const sideIsHome = pick.selection === game.home
  const team = pick.market === 'total' ? null : pick.selection
  const opp = team ? (sideIsHome ? game.away : game.home) : null
  const sideMargin = sideIsHome ? proj.margin : -proj.margin

  // How the number compares with the line.
  if (pick.market === 'spread') {
    const covered = sideMargin + pick.line
    evidence.push(`The model has ${team} ${sideMargin >= 0 ? 'winning' : 'losing'} by ${pts(sideMargin)}; at ${signed(pick.line)} that is ${pts(covered)} points of cushion.`)
  } else if (pick.market === 'total') {
    evidence.push(`The model projects ${proj.total.toFixed(1)} points, ${pts(proj.total - pick.line)} ${pick.selection === 'over' ? 'above' : 'below'} the ${pick.line} total.`)
  } else if (pick.market === 'moneyline' && pick.marketProb != null) {
    evidence.push(`The model gives ${team} ${pct(pick.modelProb)} to win; the price implies ${pct(pick.marketProb)} without the vig.`)
  }

  // Second opinion.
  const epa = ctx.agreement?.models?.epa?.margin
  if (epa != null && pick.market !== 'total') {
    const epaSide = sideIsHome ? epa : -epa
    const agrees = pick.market === 'spread' ? epaSide + pick.line > 0 : epaSide > 0
    const says = `${team} ${epaSide >= 0 ? 'winning' : 'losing'} by ${pts(epaSide)}`
    ;(agrees ? evidence : risks).push(agrees
      ? `The separate EPA model agrees: it has ${says}.`
      : `The separate EPA model disagrees: it has ${says}.`)
  }

  // Adjustments inside the projection that favour or cut against the side.
  for (const s of ['home', 'away']) {
    const c = proj.qbOut?.[s]
    if (!c) continue
    const helps = team ? (game[s] === opp) : null
    const text = `${game[s]}'s regular starter ${c.name} ${c.reason === 'projected-starter' ? 'is not the listed starter' : 'is Out'}${c.backup ? ` (${c.backup} expected)` : ''} — worth ${pts(c.points ?? 0)} points in the projection.`
    if (helps === true) evidence.push(text)
    else if (helps === false) risks.push(`${text} Backup quarterbacks are the hardest thing here to size.`)
    else risks.push(`${text} How the backup plays is the hardest thing here to size.`)
  }
  if (proj.divisional && team) {
    const shift = sideIsHome ? proj.divisional.marginShift : -proj.divisional.marginShift
    if (Math.abs(shift) >= 0.25) (shift > 0 ? evidence : risks).push(`Divisional history moves the margin ${pts(shift)} toward ${shift > 0 ? team : opp} (capped, fitted against closing lines).`)
  }
  if (proj.weather?.totalShift && pick.market === 'total') {
    const helps = (proj.weather.totalShift < 0) === (pick.selection === 'under')
    const what = (proj.weather.parts ?? []).map((x) => x.label.toLowerCase()).join(' and ') || 'weather'
    ;(helps ? evidence : risks).push(`${what[0].toUpperCase()}${what.slice(1)}: ${proj.weather.totalShift > 0 ? 'adds' : 'takes'} ${pts(proj.weather.totalShift)} points ${proj.weather.totalShift > 0 ? 'to' : 'off'} the projected total (fitted since 2008).`)
  }

  // The record of leans this size.
  const rec = recordFor(pick.market, pick.edge)
  if (rec?.n) {
    const winPct = rec.winPct ?? rec.w / Math.max(1, rec.w + rec.l)
    const text = pick.market === 'moneyline'
      ? `Leans this size since 2010: ${rec.n} bets, ${rec.roi >= 0 ? '+' : ''}${(rec.roi * 100).toFixed(1)}% return.`
      : `Leans this size since 2010 went ${rec.w}-${rec.l} (${(winPct * 100).toFixed(1)}%) against the closing line; ${(BREAK_EVEN * 100).toFixed(1)}% is break-even at -110.`
    ;(rec.beatsVig ? evidence : risks).push(rec.beatsVig ? text : `${text} Not enough to beat the vig.`)
  }

  // It loses this often anyway.
  if (pick.modelProb != null) risks.unshift(`Even taking the model at its word, this loses about ${pct(1 - pick.modelProb)} of the time${pick.pushProb > 0.01 ? ` (plus ${pct(pick.pushProb)} pushes)` : ''}.`)

  // Injuries on the official report.
  for (const t of team ? [team, opp] : [game.home, game.away]) {
    const line = injuryLine(t, ctx.injuries?.[t])
    if (!line) continue
    const bits = `${t}: ${line.out} out or doubtful, ${line.q} questionable — ${line.named.join(', ')}`
    if (team && t === opp && line.out > 0) evidence.push(`Official report: ${bits}.`)
    else if (line.q > 0 || (team && t === team && line.out > 0) || !team) risks.push(`Official report: ${bits}. Inactives come 90 minutes before kickoff.`)
  }
  if (ctx.injuries === null) risks.push("This week's official injury report is not on file yet.")

  // Weather and time.
  const f = ctx.forecast
  if (f && pick.market === 'total') {
    if (f.windMph >= 15 && pick.selection === 'under') evidence.push(`Forecast wind ${Math.round(f.windMph)} mph; games with 15+ mph have gone under about 57% of the time since 2008.`)
    if (f.windMph >= 15 && pick.selection === 'over') risks.push(`Forecast wind ${Math.round(f.windMph)} mph cuts against the over.`)
    if (f.snowIn >= 0.5 || f.precipIn >= 0.25) risks.push(`${f.snowIn >= 0.5 ? `${f.snowIn.toFixed(1)}" of snow` : `${f.precipIn.toFixed(2)}" of rain`} in the forecast — the model only adjusts for wind.`)
  }
  if (ctx.daysToKickoff != null && ctx.daysToKickoff > 3 && f) risks.push('Kickoff is more than three days out; the forecast and injury picture can still change.')

  // Market movement.
  const m = ctx.lineMove
  if (m && pick.market === 'spread' && m.openSpreadHome != null && m.spreadHome != null && m.openSpreadHome !== m.spreadHome) {
    const towardSide = sideIsHome ? m.spreadHome < m.openSpreadHome : m.spreadHome > m.openSpreadHome
    ;(towardSide ? evidence : risks).push(`The line moved from ${signed(m.openSpreadHome)} to ${signed(m.spreadHome)} (${game.home}) — ${towardSide ? `toward ${team}` : `away from ${team}`}. Moves reflect where money and information went, not confirmed sharp action.`)
  }
  if (m && pick.market === 'total' && m.openTotal != null && m.total != null && m.openTotal !== m.total) {
    const toward = (m.total > m.openTotal) === (pick.selection === 'over')
    ;(toward ? evidence : risks).push(`The total moved from ${m.openTotal} to ${m.total} — ${toward ? 'the same way' : 'against this side'}.`)
  }

  // The game-level confidence notes that cut against it.
  // (the quarterback one is already covered above).
  const hasQb = proj.qbOut?.home || proj.qbOut?.away
  if (ctx.confidence?.level === 'low') {
    for (const f2 of ctx.confidence.factors ?? []) if (!/agree closely/.test(f2) && !(hasQb && /\bQB\b/.test(f2))) risks.push(f2)
  }

  return { evidence, risks: [...new Set(risks)] }
}
