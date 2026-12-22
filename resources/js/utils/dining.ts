import type { DiningPlace } from '@/types/placeAnalysis'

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
