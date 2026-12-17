import type { Map as MapLibreMap } from 'maplibre-gl'
import type { AnalysisLayer } from '@/place-analysis'

export const serviceBoundaryLayers = ['pa-service-boundary-casing', 'pa-service-boundary-line']

export function setVisibility(map: MapLibreMap, id: string, visible: boolean) {
    if (!map.getLayer(id)) return
    const desired = visible ? 'visible' : 'none'
    if (map.getLayoutProperty(id, 'visibility') !== desired) map.setLayoutProperty(id, 'visibility', desired)
}

export const layerFillGroups: Record<AnalysisLayer, string[]> = {
    objects: ['pa-poi-fill', 'pa-poi-outline'],
    satellite: ['pa-satellite-clip-start', 'pa-satellite-true-color-raster', 'pa-satellite-ndvi-raster', 'pa-ndvi-classes-raster', 'pa-satellite-clip-end',
        'pa-ndvi-date-left-clip-start', 'pa-ndvi-date-left-raster', 'pa-ndvi-date-left-clip-end',
        'pa-ndvi-date-right-clip-start', 'pa-ndvi-date-right-raster', 'pa-ndvi-date-right-clip-end',
        'pa-comparison-a-clip-start', 'pa-comparison-a-raster', 'pa-comparison-a-clip-end',
        'pa-comparison-b-clip-start', 'pa-comparison-b-raster', 'pa-comparison-b-clip-end'],
    stations: [],
    radius: ['pa-radius-fill', 'pa-radius-casing', 'pa-radius-line'],
}

export function orderAnalysisLayers(map: MapLibreMap, order: readonly AnalysisLayer[]) {
    const ordered = order.filter(key => layerFillGroups[key].length)
    // Layer keys are listed top-to-bottom; MapLibre moveLayer appends on top.
    for (const key of [...ordered].reverse()) {
        for (const id of layerFillGroups[key]) {
            if (map.getLayer(id)) map.moveLayer(id)
        }
    }
    for (const id of ['pa-comparison-fill', 'pa-comparison-hatch', 'pa-comparison-outline',
        'pa-comparison-a-casing', 'pa-comparison-a-outline', 'pa-comparison-b-casing', 'pa-comparison-b-outline', ...serviceBoundaryLayers,
        'pa-address-fill', 'pa-address-outline', 'pa-address-point']) {
        if (map.getLayer(id)) map.moveLayer(id)
    }
}
