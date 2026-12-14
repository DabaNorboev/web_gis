import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl'

export const buildingCategories = {
    residential: { label: 'Жилые', color: '#88715c' },
    institutions: { label: 'Образование и медицина', color: '#a82f76' },
    business: { label: 'Офисы и общепит', color: '#b76414' },
    leisure: { label: 'Спорт и досуг', color: '#24794f' },
    industrial: { label: 'Промышленные', color: '#6a4aa0' },
    unknown: { label: 'Категория неизвестна', color: '#717780' },
}
export type BuildingCategory = keyof typeof buildingCategories
export type BuildingScope = { scope: 'circle'; lon: number; lat: number; radius_m: number }
    | { scope: 'viewport'; west: number; south: number; east: number; north: number; corners: [number, number][] }
export type BuildingResponse = {
    coverage: 'COVERED' | 'PARTIAL' | 'OUTSIDE' | 'UNKNOWN';
    snapshot_id: number; total: number | null; found: number; scope: BuildingScope['scope'];
    counts: Partial<Record<BuildingCategory, number>>; map_limited: boolean;
    geometry: FeatureCollection<Polygon | MultiPolygon, {
        category: BuildingCategory;
        height_m?: number | null;
        base_m?: number | null;
        height_source?: 'height' | 'levels' | 'unavailable';
    }>;
}
export const emptyBuildings: FeatureCollection<Polygon | MultiPolygon> = { type: 'FeatureCollection', features: [] }
export const buildingColorExpression: ExpressionSpecification = [
    'match', ['get', 'category'],
    'residential', buildingCategories.residential.color,
    'institutions', buildingCategories.institutions.color,
    'business', buildingCategories.business.color,
    'leisure', buildingCategories.leisure.color,
    'industrial', buildingCategories.industrial.color,
    buildingCategories.unknown.color,
]

export const vectorBasemapSourceId = 'openmaptiles'
export const buildingCategoryLayer = 'pa-categorized-buildings'
export const buildingsMinZoom = 15

export function firstLabelLayer(instance: MapLibreMap) {
    return instance.getStyle().layers.find(layer => layer.type === 'symbol' && layer.layout?.['text-field'])?.id
}
