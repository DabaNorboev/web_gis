import type { Polygon } from 'geojson'

export interface MapDraft {
    pendingPoint: AnalysisPoint | null
    pendingDraggable: boolean
    pendingStreet: boolean
    draftArea: Polygon | null
    draftMode: boolean
    moveMode: boolean
    pickMode: boolean
    checkingSelection: boolean
}

export type AnalysisTab = 'overview' | 'objects' | 'satellite' | 'air'
export type AnalysisLayer = 'objects' | 'satellite' | 'stations' | 'radius'
export type SatelliteMode = 'snapshot' | 'ndvi'
export type { AnalysisPoint, PoiCategory } from '@/types/placeAnalysis'
import type { AnalysisBlock, AnalysisPoint, PoiCategory, PoiData } from '@/types/placeAnalysis'
export interface PlaceSelection extends AnalysisPoint { id: string | null; label: string }

export const defaultPoiCategories: readonly PoiCategory[] = ['official_stop', 'grocery', 'pharmacy', 'park', 'school', 'kindergarten']
export const categoryOrder: PoiCategory[] = [...defaultPoiCategories,
    'post_office', 'library', 'playground', 'food', 'finance', 'medical', 'sport', 'culture', 'mfc']
export const poiGroups: { label: string; categories: PoiCategory[] }[] = [
    { label: 'Повседневные услуги', categories: ['grocery', 'post_office', 'finance', 'mfc'] },
    { label: 'Отдых и спорт', categories: ['park', 'playground', 'sport', 'culture'] },
    { label: 'Образование', categories: ['school', 'kindergarten', 'library'] },
    { label: 'Здоровье', categories: ['pharmacy', 'medical'] },
    { label: 'Питание', categories: ['food'] },
    { label: 'Транспорт', categories: ['official_stop'] },
]
export type PoiPreset = 'all' | 'none' | 'defaults'

export function foodSource(block?: AnalysisBlock<'poi'>) {
    if (block?.dining?.data) return 'Cafe_QGIS'
    if (block?.status !== 'READY' || block.data.counts_by_category.food === undefined) return null
    return (block.availability_by_category?.food?.status ?? 'READY') === 'READY' ? 'OSM' : null
}

type FoodSelection = { foodSource: ReturnType<typeof foodSource>; dining?: AnalysisBlock<'poi'>['dining'] }
export function differentFoodSources(a?: FoodSelection, b?: FoodSelection) {
    return !!a?.foodSource && !!b?.foodSource
        && (a.foodSource !== b.foodSource || a.dining?.data?.snapshot !== b.dining?.data?.snapshot)
}

export function uniquePois<T extends { id: string }>(items: readonly T[]): T[] {
    const seen = new Set<string>()
    return items.filter(item => {
        if (seen.has(item.id)) return false
        seen.add(item.id)
        return true
    })
}

export function poiTotal(data: PoiData, categories: readonly PoiCategory[]) {
    let total = 0
    for (const category of categories) {
        const count = poiCategoryCount(data, category)
        if (count === null) return null
        total += count
    }
    const observations = data.items.filter(item => categories.includes(item.category))
    const duplicates = observations.length - uniquePois(observations).length
    return total - duplicates
}

export function financeSummary(data: PoiData | null | undefined) {
    if (data?.counts_by_category.finance == null) return null
    const items = data.items.filter(item => item.category === 'finance')
    return `Банки · ${items.filter(item => item.subtype === 'bank').length}, банкоматы · ${items.filter(item => item.subtype === 'atm').length}`
}

export function poiCategoryCount(data: PoiData | null | undefined, category: PoiCategory): number | null {
    if (category === 'official_stop') return data?.official_stop_summary?.found_count ?? null
    return data?.counts_by_category[category] ?? null
}

export const categoryMeta: Record<PoiCategory, { label: string; objectLabel: string; color: string }> = {
    grocery: { label: 'Продукты', objectLabel: 'Продуктовый магазин', color: '#7c3aed' },
    pharmacy: { label: 'Аптеки', objectLabel: 'Аптека', color: '#a82461' },
    official_stop: { label: 'Остановки', objectLabel: 'Остановка', color: '#2b6cb0' },
    park: { label: 'Парки и скверы', objectLabel: 'Парк', color: '#4d7c0f' },
    school: { label: 'Школы', objectLabel: 'Школа', color: '#78592c' },
    post_office: { label: 'Почта', objectLabel: 'Отделение почты', color: '#1e40af' },
    library: { label: 'Библиотеки', objectLabel: 'Библиотека', color: '#6b21a8' },
    playground: { label: 'Детские площадки', objectLabel: 'Детская площадка', color: '#b45309' },
    food: { label: 'Кафе и рестораны', objectLabel: 'Общественное питание', color: '#9a3412' },
    finance: { label: 'Банки и банкоматы', objectLabel: 'Финансовые услуги', color: '#0f766e' },
    medical: { label: 'Медучреждения', objectLabel: 'Медучреждение', color: '#be123c' },
    sport: { label: 'Спорт', objectLabel: 'Спортивный объект', color: '#0369a1' },
    mfc: { label: 'МФЦ', objectLabel: 'МФЦ', color: '#92400e' },
    culture: { label: 'Культурные центры', objectLabel: 'Культурный центр', color: '#7e22ce' },
    kindergarten: { label: 'Детские сады', objectLabel: 'Детский сад', color: '#a63b78' },
}

const subtypeLabels: Record<string, string> = {
    bank: 'Банк', atm: 'Банкомат', cafe: 'Кафе', restaurant: 'Ресторан', fast_food: 'Быстрое питание',
    hospital: 'Больница', clinic: 'Поликлиника', doctors: 'Врачебный кабинет', dentist: 'Стоматология',
    sports_centre: 'Спорткомплекс', stadium: 'Стадион', swimming_pool: 'Бассейн', fitness_centre: 'Фитнес-центр',
    sports_hall: 'Спортивный зал', pitch: 'Спортивная площадка', arts_centre: 'Центр искусств',
    cultural_centre: 'Культурный центр', conflict: 'Подтип не уточнён, теги источника расходятся',
}

export function poiSubtype(subtype?: string) {
    return subtype ? subtypeLabels[subtype] : undefined
}

export function poiName(poi: { name: string | null; category: PoiCategory; subtype?: string }): string {
    const name = poi.name?.trim()
    return name && name !== 'Без названия' ? name : poiSubtype(poi.subtype) ?? categoryMeta[poi.category].objectLabel
}

const poiDistanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

export function formatPoiDistance(metres: number, compact = false): string {
    return `${poiDistanceFormat.format(metres)} м${compact ? '' : ' по прямой'}`
}

export function normalizeAnalysisRadius(value: number): number | null {
    return Number.isFinite(value) ? Math.min(1000, Math.max(200, Math.round(value))) : null
}
