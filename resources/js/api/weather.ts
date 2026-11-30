import { ApiRequestError, requestJson } from '@/api/errors'
import type { AnalysisPoint } from '@/place-analysis'

export type CurrentWeather = {
    reference: AnalysisPoint
    valid_at: string
    temperature_c: number | null
    wind_speed_m_s: number | null
    wind_direction_deg: number | null
}

type WindSector = { direction_deg: number; hours: number; share: number | null }
export type WindRose = {
    start_date: string
    end_date: string
    expected_hours: number
    missing_hours: number
    calm_hours: number
    calm_share: number | null
    sectors: WindSector[]
}

export type StationSide = 'from' | 'towards' | null
export type StationLink = { place: AnalysisPoint; station: AnalysisPoint }

function invalidWeather(): never {
    throw new ApiRequestError('invalid_response')
}

function between(value: unknown, min: number, max: number): value is number {
    return typeof value === 'number' && value >= min && value <= max
}

function optionalNumber(value: unknown, min: number, max: number): value is number | null {
    return value === null || between(value, min, max)
}

function weatherOptions(signal: AbortSignal): RequestInit {
    return {
        signal, credentials: 'same-origin', cache: 'no-store', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' },
    }
}

export async function fetchCurrentWeather(signal: AbortSignal): Promise<CurrentWeather> {
    const data = await requestJson('/api/v1/weather/current', weatherOptions(signal)) as Partial<CurrentWeather> | null
    if (!data?.reference || !between(data.reference.lon, -180, 180) || !between(data.reference.lat, -90, 90)
        || typeof data.valid_at !== 'string' || !Number.isFinite(Date.parse(data.valid_at))
        || !optionalNumber(data.temperature_c, -Number.MAX_VALUE, Number.MAX_VALUE)
        || !optionalNumber(data.wind_speed_m_s, 0, Number.MAX_VALUE)
        || !optionalNumber(data.wind_direction_deg, 0, 360) || data.wind_direction_deg === 360
        || (data.wind_direction_deg !== null && !data.wind_speed_m_s)) invalidWeather()
    return {
        reference: data.reference, valid_at: data.valid_at, temperature_c: data.temperature_c,
        wind_speed_m_s: data.wind_speed_m_s, wind_direction_deg: data.wind_direction_deg,
    }
}

function dayNumber(value: unknown): number {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
    const time = Date.parse(value)
    return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? time / 86_400_000 : NaN
}

function validShare(share: unknown, hours: number, total: number): boolean {
    return total === 0 ? share === null : between(share, 0, 1) && Math.abs(share - hours / total) < 1e-10
}

export async function fetchWindRose(signal: AbortSignal): Promise<WindRose> {
    const data = await requestJson('/api/v1/weather/wind-rose', weatherOptions(signal)) as (WindRose & { timezone: string; model: string }) | null
    if (!data || dayNumber(data.end_date) - dayNumber(data.start_date) !== 29
        || data.timezone !== 'Asia/Krasnoyarsk' || data.model !== 'ECMWF IFS'
        || data.expected_hours !== 720 || !Number.isInteger(data.missing_hours) || !between(data.missing_hours, 0, 720)
        || !Number.isInteger(data.calm_hours) || !between(data.calm_hours, 0, 720)
        || !Array.isArray(data.sectors) || data.sectors.length !== 8) invalidWeather()
    const total = data.expected_hours - data.missing_hours
    if (!data.sectors.every((sector, index) => sector?.direction_deg === 45 * index
        && Number.isInteger(sector.hours) && between(sector.hours, 0, total) && validShare(sector.share, sector.hours, total))
        || data.sectors.reduce((sum, sector) => sum + sector.hours, data.calm_hours) !== total
        || !validShare(data.calm_share, data.calm_hours, total)) invalidWeather()
    return data
}

export async function fetchStationSide(link: StationLink, direction: number, signal: AbortSignal): Promise<StationSide> {
    const data = await requestJson('/api/v1/place-analysis/wind-station', {
        ...weatherOptions(signal), method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...link, direction_from_deg: direction }),
    }) as { side?: StationSide } | null
    if (!data || (data.side !== null && data.side !== 'from' && data.side !== 'towards')) invalidWeather()
    return data.side
}
