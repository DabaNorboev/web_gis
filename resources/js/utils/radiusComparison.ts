import { categoryOrder } from '@/place-analysis'
import type { AnalysisBlock, AnalysisPoi, PlaceAnalysisResponse, PoiCategory } from '@/types/placeAnalysis'

export interface RadiusCategoryChange {
    category: PoiCategory
    added: AnalysisPoi[]
    removed: AnalysisPoi[]
}

export interface RadiusComparison {
    previous: PlaceAnalysisResponse
    currentRadius: number
    categories: RadiusCategoryChange[]
    skipped: boolean
}

type ReadyPoi = Extract<AnalysisBlock<'poi'>, { status: 'READY' }>

function comparableDataset(block: ReadyPoi, category: PoiCategory, items: AnalysisPoi[]) {
    if (block.coverage?.by_category?.[category]?.status !== 'COVERED'
        || (block.availability_by_category?.[category]?.status ?? 'READY') !== 'READY') return null

    const count = category === 'official_stop'
        ? block.data.official_stop_summary?.found_count : block.data.counts_by_category[category]
    if (count !== items.length) return null
    const dataset = block.data.dataset_by_category ? block.data.dataset_by_category[category] : items[0]?.dataset_import_id
    return dataset != null && items.every(item => item.dataset_import_id === dataset) ? dataset : null
}

export function compareRadii(previous: PlaceAnalysisResponse, current: PlaceAnalysisResponse): RadiusComparison | null {
    const before = previous.blocks.poi
    const after = current.blocks.poi
    if (before?.status !== 'READY' || after?.status !== 'READY' || previous.radius_m === current.radius_m
        || previous.place.kind !== current.place.kind
        || previous.place.point.lon !== current.place.point.lon || previous.place.point.lat !== current.place.point.lat) return null

    const keys = categoryOrder.filter(category => category in before.data.counts_by_category || category in after.data.counts_by_category)
    const categories: RadiusCategoryChange[] = []
    for (const category of keys) {
        const oldItems = before.data.items.filter(item => item.category === category)
        const newItems = after.data.items.filter(item => item.category === category)
        const dataset = comparableDataset(before, category, oldItems)
        if (before.method_version !== after.method_version || dataset === null
            || dataset !== comparableDataset(after, category, newItems)) continue
        const oldIds = new Set(oldItems.map(item => item.id))
        const newIds = new Set(newItems.map(item => item.id))
        categories.push({ category, added: newItems.filter(item => !oldIds.has(item.id)), removed: oldItems.filter(item => !newIds.has(item.id)) })
    }
    return { previous, currentRadius: current.radius_m, categories, skipped: categories.length < keys.length }
}
