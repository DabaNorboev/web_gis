import type { AirObservation } from '@/types/placeAnalysis'

// Keep a shared scale for both series. Each gap starts a new SVG subpath.
export function airChart(rows: AirObservation[], comparedRows: AirObservation[], vertical: boolean) {
    const primaryValues = rows.flatMap(row => row.value === null ? [] : [row.value])
    const secondaryValues = comparedRows.flatMap(row => row.value === null ? [] : [row.value])
    const values = [...primaryValues, ...secondaryValues]
    const lowest = Math.min(0, ...values)
    const highest = Math.max(0, ...values)
    const roughStep = highest / 4 - lowest / 4
    const magnitude = 10 ** Math.floor(Math.log10(roughStep))
    const factor = [1, 2, 2.5, 5, 10].find(candidate => candidate >= roughStep / magnitude) ?? 10
    const step = magnitude * factor
    const first = Math.floor(lowest / step)
    const last = Math.ceil(highest / step)
    const rounded = step > 0 && Number.isFinite(first * step) && Number.isFinite(last * step)
    const min = rounded ? first * step : lowest
    const max = rounded ? last * step : highest
    // Scale around zero even if a source supplied a negative reading.
    const scale = Math.max(-min, max) || 1
    const range = max / scale - min / scale || 1
    const position = (value: number) => 100 * (value / scale - min / scale) / range
    const zero = position(0)
    const ticks = !values.length ? [] : min === max ? [0] :
        rounded ? Array.from({ length: last - first + 1 }, (_, i) => (last - i) * step)
            : [1, 0.75, 0.5, 0.25, 0].map(fraction => (1 - fraction) * min + fraction * max)
    function line(series: AirObservation[]) {
        const points = series.map((row, i) => {
            if (row.value === null) return null
            const time = 100 * (i + 0.5) / series.length
            const value = position(row.value)
            return vertical ? { x: value, y: 100 - time } : { x: time, y: 100 - value }
        })
        const path = points.map((point, i) => point ? (points[i - 1] ? 'L' : 'M') + point.x + ',' + point.y : '').join('')
        return { path, points }
    }
    return {
        valueCount: primaryValues.length, comparisonCount: secondaryValues.length, ticks, zero,
        primary: line(rows), secondary: line(comparedRows),
    }
}
