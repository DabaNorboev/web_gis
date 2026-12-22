import { categoryMeta, categoryOrder } from '@/place-analysis'
import type { PlaceComparisonSummary } from './placeComparisonSummary'

export function comparePoiCounts(columns: readonly (PlaceComparisonSummary['poi'] | undefined)[]) {
    const hasDining = columns.some(poi => poi?.dining)
    const rows = categoryOrder.map(key => ({
        key, label: categoryMeta[key].label,
        counts: columns.map(poi => poi?.counts[key]),
    })).filter(row => (row.key === 'food' && hasDining) || row.counts.some(count => count !== undefined) || ['official_stop', 'grocery', 'pharmacy', 'park'].includes(row.key))
    const equal = rows.filter(({ key, counts: [a, b] }) => !(key === 'food' && hasDining) && a != null && a === b)
    const different = rows.filter(row => !equal.includes(row))
    const maximum = Math.max(1, ...different.flatMap(row => row.counts.map(count => count ?? 0)))
    return { equal, different, maximum }
}

type Air = PlaceComparisonSummary['air']
export function compareStationReadings(a: Air, b: Air | undefined, retryable: boolean) {
    const station = a.stationId && a.stationId === b?.stationId ? a.station : null
    const hour = a.hour && a.hour === b?.hour ? a.hour : null
    const day = a.hour && b?.hour && a.hour.slice(0, 10) === b.hour.slice(0, 10) ? a.hour.slice(0, 10) : null
    const sameReading = !retryable && !!hour && !!a.version && a.version === b?.version && a.value !== null && a.value === b.value
    const bothMissing = !a.stationId && b?.stationId === null && !a.loading && !b.loading && a.text === b.text && !retryable
    return { station, hour, day, sameReading, bothMissing }
}

const precision = new Intl.NumberFormat('en', { maximumFractionDigits: 2, useGrouping: false })
type Vegetation = PlaceComparisonSummary['satellite']
export function compareVegetation(a: Vegetation, b: Vegetation | undefined, equalRadius: boolean) {
    const comparable = equalRadius && !!a.version && a.version === b?.version && !!a.date && a.date === b.date
    if (a.value == null || b?.value == null) {
        return { comparable, hasValues: false, similar: false, sameText: false, coverage: null, difference: null }
    }
    // Display tolerance only. Decide from raw values, subtract the displayed values.
    const similar = comparable && Math.abs(a.value - b.value) < .02 - 1e-10
    const difference = !comparable || similar ? null : {
        higher: a.value > b.value ? 'a' : 'b',
        amount: Math.abs(Number(precision.format(a.value)) - Number(precision.format(b.value))),
    }
    return {
        comparable, hasValues: true, similar, difference,
        sameText: comparable && a.text === b.text,
        coverage: a.coverage === b.coverage ? a.coverage : null,
    }
}

const percent = new Intl.NumberFormat('ru-RU', { style: 'percent', maximumFractionDigits: 1 })
export function overlapLabel(fraction: number | null | undefined) {
    if (fraction == null) return null
    if (!fraction) return 'Зоны не пересекаются'
    const formatted = fraction < .001 ? '< 0,1%' : fraction < 1 && fraction > .999 ? '> 99,9%' : percent.format(fraction)
    return fraction >= .95 ? `А ≈ Б · ${formatted} пересечения` : `Пересечение ${formatted}`
}
