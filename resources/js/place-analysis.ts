export type AnalysisTab = 'overview' | 'objects' | 'satellite' | 'air'
export type AnalysisLayer = 'objects' | 'satellite' | 'stations' | 'radius'
export type SatelliteMode = 'snapshot' | 'ndvi'
export type { AnalysisPoint, PoiCategory } from '@/types/placeAnalysis'
import type { AnalysisPoint, PoiCategory } from '@/types/placeAnalysis'
export interface PlaceSelection extends AnalysisPoint { id: string | null; label: string }

export const categoryOrder: PoiCategory[] = ['grocery', 'pharmacy', 'official_stop', 'park', 'school', 'kindergarten']

export const categoryMeta: Record<PoiCategory, { label: string; objectLabel: string; color: string }> = {
    grocery: { label: 'Продукты', objectLabel: 'Продуктовый магазин', color: '#7c3aed' },
    pharmacy: { label: 'Аптеки', objectLabel: 'Аптека', color: '#a82461' },
    official_stop: { label: 'Остановки', objectLabel: 'Остановка', color: '#2b6cb0' },
    park: { label: 'Парки', objectLabel: 'Парк', color: '#4d7c0f' },
    school: { label: 'Школы', objectLabel: 'Школа', color: '#78592c' },
    kindergarten: { label: 'Детские сады', objectLabel: 'Детский сад', color: '#a63b78' },
}

export function poiName(poi: { name: string | null; category: PoiCategory }): string {
    const name = poi.name?.trim()
    return name && name !== 'Без названия' ? name : categoryMeta[poi.category].objectLabel
}
