import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson'
import type { Map as MapLibreMap } from 'maplibre-gl'

export const emptyBuildings: FeatureCollection<Polygon | MultiPolygon> = { type: 'FeatureCollection', features: [] }
export const vectorBasemapSourceId = 'openmaptiles'
export const buildingsMinZoom = 15

export function firstLabelLayer(instance: MapLibreMap) {
    return instance.getStyle().layers.find(layer => layer.type === 'symbol' && layer.layout?.['text-field'])?.id
}
