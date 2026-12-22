import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl'

export const buildingCategories = {
    education: { label: 'Образование', color: '#8351ac' },
    medical: { label: 'Медицина', color: '#ce385d' },
    retail: { label: 'Торговля', color: '#c76b14' },
    dining: { label: 'Общепит', color: '#da9c10' },
    business: { label: 'Офисы и коммерческие здания', color: '#3267ba' },
    civic: { label: 'Общественные и административные', color: '#16828a' },
    leisure: { label: 'Спорт и досуг', color: '#24794f' },
    culture: { label: 'Культура', color: '#bb469e' },
    industrial: { label: 'Промышленность и склады', color: '#52517d' },
    parking: { label: 'Гаражи и паркинги', color: '#586e79' },
    residential: { label: 'Жилые', color: '#88715c' },
    unknown: { label: 'Без категории', color: '#717780' },
}
export type BuildingCategory = keyof typeof buildingCategories
export const buildingKeys = Object.keys(buildingCategories) as BuildingCategory[]
export const defaultBuildings = buildingKeys.filter(key => !['residential', 'parking', 'unknown'].includes(key))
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
export function buildingColorExpression(selected = buildingKeys, fallback = buildingCategories.unknown.color): ExpressionSpecification {
    const [first, ...rest] = selected
    if (!first) return ['literal', fallback]
    return ['match', ['get', 'category'], first, buildingCategories[first].color,
        ...rest.flatMap(key => [key, buildingCategories[key].color]), fallback]
}

export const vectorBasemapSourceId = 'openmaptiles'
export const buildingCategoryLayer = 'pa-categorized-buildings'
export const buildingsMinZoom = 15

export function firstLabelLayer(instance: MapLibreMap) {
    return instance.getStyle().layers.find(layer => layer.type === 'symbol' && layer.layout?.['text-field'])?.id
}
