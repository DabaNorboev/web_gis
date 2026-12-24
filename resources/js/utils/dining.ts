import type { AnalysisBlock, DiningPlace } from '@/types/placeAnalysis'

export function diningSummary(places: readonly DiningPlace[]) {
    const prices = places.map(p => p.price).sort((a, b) => a - b)
    const middle = Math.floor(prices.length / 2)
    const median = !prices.length ? null : prices.length % 2 ? prices[middle]! : (prices[middle - 1]! + prices[middle]!) / 2
    function counts(key: 'kind' | 'cuisine') {
        const totals = new Map<string, number>()
        for (const p of places) totals.set(p[key], (totals.get(p[key]) ?? 0) + 1)
        return [...totals].sort((a, b) => b[1] - a[1])
    }
    return { median, min: prices[0] ?? null, max: prices.at(-1) ?? null, kinds: counts('kind'), cuisines: counts('cuisine') }
}

export function diningDetails(place: DiningPlace) {
    return [place.kind, place.cuisine + ' кухня', 'Средний чек ' + place.price + ' ₽'].join(' · ')
}

// The API keeps both sources. Replace only the food purpose before counting or grouping POIs.
export function withDining(block: AnalysisBlock<'poi'> | undefined, filtered?: DiningPlace[] | null): AnalysisBlock<'poi'> | undefined {
    const source = block?.dining?.data
    if (!source) return block
    // Only the display model combines sources. Keep the original request phase for retries.
    const data = block.data ?? {
        items: [], count: null,
        counts_by_category: { grocery: null, pharmacy: null, official_stop: null, park: null },
    }
    const places = filtered ?? source.places
    const items = data.items.filter(p => p.category !== 'food')
    for (const p of places) items.push({
        id: `dining:${source.snapshot}:${p.id}`, category: 'food', name: p.name, address: null,
        point: { lon: p.lon, lat: p.lat }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
        distance_m: p.distance_m, access: null, source: 'Cafe_QGIS',
        dataset_import_id: source.snapshot, source_version: source.version, observed_at: null,
        source_updated_at: null, diningDetails: diningDetails(p),
    })
    items.sort((a, b) => a.distance_m - b.distance_m)
    const counts = { ...data.counts_by_category, food: source.coverage === 'COVERED' ? places.length : null }
    const coverage = block.coverage
    const completeness = block.completeness
    const states = block.availability_by_category
    return {
        ...block, status: 'READY', code: null,
        data: { ...data, items, counts_by_category: counts,
            count: Object.values(counts).includes(null) ? null : new Set(items.map(item => item.id)).size,
            dataset_by_category: data.dataset_by_category && { ...data.dataset_by_category, food: source.snapshot } },
        availability_by_category: states && { ...states, food: { status: 'READY', code: null, message: '' } },
        coverage: coverage?.by_category ? { ...coverage, by_category: { ...coverage.by_category,
            food: { status: source.coverage, reason: 'CAFE_QGIS', available_radius_m: null } } } : coverage,
        completeness: completeness?.by_category ? { ...completeness, by_category: { ...completeness.by_category,
            food: { status: source.completeness, reason: 'CAFE_QGIS' } } } : completeness,
    }
}
