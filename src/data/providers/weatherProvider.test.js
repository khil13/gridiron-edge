import { describe, it, expect, vi, afterEach } from 'vitest'
import { fetchGameWeather, describeWeatherCode } from './weatherProvider.js'

afterEach(() => {
  vi.unstubAllGlobals()
})

const hourlyResponse = (times, overrides = {}) => ({
  ok: true,
  json: async () => ({
    hourly: {
      time: times,
      temperature_2m: times.map((_, i) => 45 + i),
      wind_speed_10m: times.map((_, i) => 8 + i),
      precipitation_probability: times.map((_, i) => 10 * i),
      weather_code: times.map(() => 61),
      ...overrides
    }
  })
})

describe('fetchGameWeather', () => {
  it('returns the forecast for the hour nearest kickoff', async () => {
    const times = ['2026-09-14T17:00:00Z', '2026-09-14T18:00:00Z', '2026-09-14T19:00:00Z']
    vi.stubGlobal('fetch', vi.fn(async () => hourlyResponse(times)))

    const result = await fetchGameWeather({ lat: 39.1, lon: -84.5, kickoff: '2026-09-14T18:05:00Z' })

    expect(result.forecastFor).toBe('2026-09-14T18:00:00Z')
    expect(result.tempF).toBe(46)
    expect(result.windMph).toBe(9)
    expect(result.precipProbability).toBe(10)
    expect(result.condition).toBe('Light rain') // weather_code 61
    expect(result.source).toBe('open-meteo')
  })

  it('returns null when the kickoff falls outside the forecast\'s real coverage', async () => {
    const times = ['2026-09-14T17:00:00Z', '2026-09-14T18:00:00Z']
    vi.stubGlobal('fetch', vi.fn(async () => hourlyResponse(times)))

    // Three weeks away — nowhere near the returned hourly window.
    const result = await fetchGameWeather({ lat: 39.1, lon: -84.5, kickoff: '2026-10-05T18:00:00Z' })
    expect(result).toBeNull()
  })

  it('returns null without fetching when coordinates or kickoff are missing', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    expect(await fetchGameWeather({ lat: null, lon: -84.5, kickoff: '2026-09-14T18:00:00Z' })).toBeNull()
    expect(await fetchGameWeather({})).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('throws a real error when the API responds with a bad status, rather than returning fake data', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503 })))
    await expect(
      fetchGameWeather({ lat: 39.1, lon: -84.5, kickoff: '2026-09-14T18:00:00Z' })
    ).rejects.toThrow('503')
  })
})

describe('describeWeatherCode', () => {
  it('maps known WMO codes to plain-language conditions', () => {
    expect(describeWeatherCode(0)).toBe('Clear')
    expect(describeWeatherCode(95)).toBe('Thunderstorm')
  })

  it('returns null for an unrecognised code rather than guessing', () => {
    expect(describeWeatherCode(999)).toBeNull()
  })
})

describe('kickoffSummary', () => {
  it('takes the strongest gust and total rain and snow over the game window', async () => {
    const { kickoffSummary, GAME_HOURS } = await import('./weatherProvider.js')
    const time = Array.from({ length: 8 }, (_, i) => `2026-12-06T${String(16 + i).padStart(2, '0')}:00:00Z`)
    const h = {
      time,
      temperature_2m: time.map(() => 30),
      wind_speed_10m: time.map(() => 12),
      wind_gusts_10m: [10, 50, 22, 31, 25, 28, 60, 60],
      precipitation: [1, 0.1, 0.05, 0, 0.2, 0.3, 1, 1],
      snowfall: [0, 0.4, 0.4, 0, 0.2, 9, 9, 9],
      precipitation_probability: time.map(() => 70),
      weather_code: time.map(() => 73)
    }
    expect(GAME_HOURS).toBe(4)
    const s = kickoffSummary(h, 1) // kickoff 17:00 → 17, 18, 19, 20
    expect(s.gustMph).toBe(50)
    expect(s.maxGustMph).toBe(50)
    expect(s.precipIn).toBe(0.35)
    expect(s.snowIn).toBe(1)
    expect(s.condition).toBe('Snow')
    const later = kickoffSummary(h, 2) // 18–21
    expect(later.maxGustMph).toBe(31)
  })

  it('leaves totals null when the feed has no precipitation fields', async () => {
    const { kickoffSummary } = await import('./weatherProvider.js')
    const s = kickoffSummary({ time: ['2026-12-06T18:00:00Z'], temperature_2m: [40] }, 0)
    expect(s.precipIn).toBeNull()
    expect(s.snowIn).toBeNull()
    expect(s.maxGustMph).toBeNull()
  })
})
