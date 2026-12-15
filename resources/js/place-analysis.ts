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
import type { AnalysisPoint, PoiCategory, PoiData } from '@/types/placeAnalysis'
export interface PlaceSelection extends AnalysisPoint { id: string | null; label: string }

export const categoryOrder: PoiCategory[] = ['official_stop', 'grocery', 'pharmacy', 'park', 'school', 'kindergarten']
export const defaultPoiCategories: readonly PoiCategory[] = ['official_stop', 'grocery', 'pharmacy', 'park']
export const plannedPoiCategories = [
    'Поликлиники', 'Детские площадки', 'Кафе и рестораны', 'Спортивные объекты',
    'Библиотеки', 'Дома культуры', 'Почта', 'МФЦ', 'Банки и банкоматы',
]

export function poiCategoryCount(data: PoiData | null | undefined, category: PoiCategory): number | null {
    if (category === 'official_stop') return data?.official_stop_summary?.found_count ?? null
    return data?.counts_by_category[category] ?? null
}

export const categoryMeta: Record<PoiCategory, { label: string; objectLabel: string; color: string }> = {
    grocery: { label: 'Продукты', objectLabel: 'Продуктовый магазин', color: '#7c3aed' },
    pharmacy: { label: 'Аптеки', objectLabel: 'Аптека', color: '#a82461' },
    official_stop: { label: 'Остановки', objectLabel: 'Остановка', color: '#2b6cb0' },
    park: { label: 'Досуг', objectLabel: 'Парк', color: '#4d7c0f' },
    school: { label: 'Школы', objectLabel: 'Школа', color: '#78592c' },
    kindergarten: { label: 'Детские сады', objectLabel: 'Детский сад', color: '#a63b78' },
}

export function poiName(poi: { name: string | null; category: PoiCategory }): string {
    const name = poi.name?.trim()
    return name && name !== 'Без названия' ? name : categoryMeta[poi.category].objectLabel
}

const poiDistanceFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 })

export function formatPoiDistance(metres: number): string {
    return `${poiDistanceFormat.format(metres)} м по прямой`
}

export function normalizeAnalysisRadius(value: number): number | null {
    return Number.isFinite(value) ? Math.min(1000, Math.max(200, Math.round(value))) : null
}
