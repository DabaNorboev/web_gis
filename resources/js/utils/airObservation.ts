import type { AirObservation, AnalysisStation } from '@/types/placeAnalysis'

export function nearestAirStation(stations: readonly AnalysisStation[] = []) {
    let nearest: AnalysisStation | undefined
    for (const station of stations) {
        if (station.group === 'outside' || station.crs !== 'EPSG:4326' || station.distance_m === null) continue
        if (station.distance_m < (nearest?.distance_m ?? Infinity)) nearest = station
    }
    return nearest
}

export function airStationMarkers(stations: readonly AnalysisStation[] = []) {
    return stations.flatMap(station => station.group !== 'outside' && station.crs === 'EPSG:4326'
        ? [{ id: station.id, name: station.name, distance_m: station.distance_m, lon: station.lon, lat: station.lat }] : [])
}

const metres = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })
const kilometres = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export function airStationDistance(distance: number) {
    if (distance > 0 && distance < 1) return '< 1\u00a0м'
    return distance < 1000 ? `${metres.format(distance)}\u00a0м` : `${kilometres.format(distance / 1000)}\u00a0км`
}

export function airStationDistanceLabel(distance: number | null, kilometresOnly = false) {
    if (distance === null) return 'Расстояние неизвестно'
    if (kilometresOnly) return `${kilometres.format(distance / 1000)} км`
    return `${airStationDistance(distance)} по прямой`
}

const number = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 15 })

export function airDateLabel(value: string, withYear = true) {
    const date = `${value.slice(8, 10)}.${value.slice(5, 7)}`
    return withYear ? `${date}.${value.slice(0, 4)}` : date
}

export function airHourLabel(value: string, withYear = true) {
    return `${airDateLabel(value, withYear)}, ${value.slice(11, 16)}`
}

export function airReadingLabel(row: AirObservation) {
    if (row.value !== null) return number.format(row.value)
    if (row.missing_reason === 'SOURCE_FIELD_MISSING') return 'Нет поля в источнике'
    if (row.missing_reason === 'SOURCE_VALUE_NULL') return 'Пустое значение источника'
    return row.missing_reason === 'SOURCE_ROW_MISSING' ? 'Пропущен час' : 'Пустое значение'
}
