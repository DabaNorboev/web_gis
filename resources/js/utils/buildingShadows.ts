import type { MultiPolygon, Polygon, Position } from 'geojson'

const rad = Math.PI / 180
const krasnoyarskOffsetMinutes = 7 * 60
const maxShadowMetres = 1500

export function currentShadowDate() {
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Krasnoyarsk', year: 'numeric',
        month: '2-digit', day: '2-digit' }).format(new Date())
}

export function shadowInstant(date: string, time: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)) return null
    const instant = new Date(`${date}T${time}:00+07:00`)
    const localDate = new Date(instant.getTime() + krasnoyarskOffsetMinutes * 60000)
    return Number.isFinite(instant.getTime()) && localDate.toISOString().slice(0, 10) === date ? instant : null
}

export function shadowTimeLabel(minutes: number) {
    const withinDay = ((Math.round(minutes) % 1440) + 1440) % 1440
    return `${String(Math.floor(withinDay / 60)).padStart(2, '0')}:${String(withinDay % 60).padStart(2, '0')}`
}

// Approximate solar position, NOAA Global Monitoring Division:
// https://gml.noaa.gov/grad/solcalc/solareqns.PDF
function solarTerms(instant: Date) {
    const year = instant.getUTCFullYear()
    const day = (Date.UTC(year, instant.getUTCMonth(), instant.getUTCDate()) - Date.UTC(year, 0, 1)) / 86400000
    const yearDays = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000
    const minutes = instant.getUTCHours() * 60 + instant.getUTCMinutes()
    const gamma = 2 * Math.PI / yearDays * (day + (minutes / 60 - 12) / 24)
    const equation = 229.18 * (.000075 + .001868 * Math.cos(gamma) - .032077 * Math.sin(gamma)
        - .014615 * Math.cos(2 * gamma) - .040849 * Math.sin(2 * gamma))
    const declination = .006918 - .399912 * Math.cos(gamma) + .070257 * Math.sin(gamma)
        - .006758 * Math.cos(2 * gamma) + .000907 * Math.sin(2 * gamma)
        - .002697 * Math.cos(3 * gamma) + .00148 * Math.sin(3 * gamma)
    return { minutes, equation, declination }
}

export function shadowDaylight(lon: number, lat: number, date: string) {
    const noon = shadowInstant(date, '12:00')
    if (!noon) return null
    const { equation, declination } = solarTerms(noon)
    const cosine = -Math.tan(lat * rad) * Math.tan(declination)
    if (Math.abs(cosine) >= 1) return null
    const solarNoon = 720 - 4 * lon - equation + krasnoyarskOffsetMinutes
    const halfDay = 4 * Math.acos(cosine) / rad
    return { sunrise: shadowTimeLabel(solarNoon - halfDay), sunset: shadowTimeLabel(solarNoon + halfDay) }
}

export function shadowDirection(lon: number, lat: number, instant: Date) {
    const { minutes, equation, declination } = solarTerms(instant)
    const hour = (((minutes + equation + 4 * lon) % 1440 + 1440) % 1440 / 4 - 180) * rad
    const latitude = lat * rad
    const up = Math.sin(latitude) * Math.sin(declination) + Math.cos(latitude) * Math.cos(declination) * Math.cos(hour)
    if (up <= 0) return null
    const east = -Math.cos(declination) * Math.sin(hour)
    const north = Math.cos(latitude) * Math.sin(declination) - Math.sin(latitude) * Math.cos(declination) * Math.cos(hour)
    return { eastPerMetre: -east / up, northPerMetre: -north / up }
}

export function projectedShadow(geometry: Polygon | MultiPolygon, latitude: number, east: number, north: number, baseFraction = 0): Polygon[] {
    const dx = east / (111320 * Math.cos(latitude * rad)), dy = north / 110574
    const shift = ([x, y]: Position): Position => [x! + dx, y! + dy]
    const shiftBase = ([x, y]: Position): Position => [x! + dx * baseFraction, y! + dy * baseFraction]
    const features: Polygon[] = []
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates
    for (const polygon of polygons) {
        features.push({ type: 'Polygon', coordinates: polygon.map(ring => ring.map(shift)) })
        for (const ring of polygon) {
            for (let i = 1; i < ring.length; i++) {
                const a = ring[i - 1]!, b = ring[i]!
                const start = shiftBase(a)
                features.push({ type: 'Polygon', coordinates: [[start, shiftBase(b), shift(b), shift(a), start]] })
            }
        }
    }
    return features
}

export function boundedShadowProjection(direction: NonNullable<ReturnType<typeof shadowDirection>>, height: number, base: number) {
    const metresPerHeight = Math.hypot(direction.eastPerMetre, direction.northPerMetre)
    const projectionHeight = Math.min(height, maxShadowMetres / metresPerHeight)
    if (base >= projectionHeight) return null
    return {
        east: direction.eastPerMetre * projectionHeight,
        north: direction.northPerMetre * projectionHeight,
        baseFraction: base / projectionHeight,
        limited: projectionHeight < height,
    }
}
