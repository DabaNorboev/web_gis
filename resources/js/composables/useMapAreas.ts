import type { ComparisonOverlay } from './useMapComparison'
import { watch } from 'vue'
import type { GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import type { Feature, FeatureCollection, Polygon } from 'geojson'
import type { MapDraft } from '@/place-analysis'
import { layerFillGroups, serviceBoundaryLayers, setVisibility } from '@/utils/analysisLayerOrder'

interface MapAreas {
    analysisArea: Polygon | null
    draft: Pick<MapDraft, 'draftArea'>
    comparison: ComparisonOverlay | null
    geometryStale: boolean
    showRadius: boolean
    showServiceBoundary: boolean
}

function areaFeature(geometry: Polygon | null): Feature<Polygon> | FeatureCollection {
    return geometry ? { type: 'Feature', properties: {}, geometry } : { type: 'FeatureCollection', features: [] }
}

export function useMapAreas(readyMap: () => MapLibreMap | null, props: MapAreas) {
    function addBoundary(map: MapLibreMap, serviceBoundaryUrl: string) {
        const serviceBoundarySourceId = 'pa-service-boundary'
        map.addSource(serviceBoundarySourceId, { type: 'geojson', data: serviceBoundaryUrl, tolerance: 0 })
        const boundaryPaint = [
            { 'line-color': '#241e27', 'line-width': 5 },
            { 'line-color': '#ffd43b', 'line-width': 2.5 },
        ]
        for (const [index, id] of serviceBoundaryLayers.entries()) {
            map.addLayer({
                id, type: 'line', source: serviceBoundarySourceId,
                layout: { 'line-join': 'round', visibility: props.showServiceBoundary ? 'visible' : 'none' },
                paint: boundaryPaint[index],
            })
        }
    }

    function addRadii(map: MapLibreMap) {
        map.addSource('pa-draft-radius', { type: 'geojson', data: areaFeature(props.draft.draftArea) })
        map.addLayer({ id: 'pa-draft-radius-fill', type: 'fill', source: 'pa-draft-radius',
            paint: { 'fill-color': '#b86a18', 'fill-opacity': .1 } })
        map.addLayer({ id: 'pa-draft-radius-line', type: 'line', source: 'pa-draft-radius',
            paint: { 'line-color': '#9a5515', 'line-width': 2, 'line-dasharray': [3, 2] } })
        map.addSource('pa-radius', { type: 'geojson', data: areaFeature(props.analysisArea) })
        map.addLayer({
            id: 'pa-radius-fill',
            type: 'fill',
            source: 'pa-radius',
            paint: { 'fill-color': '#2d6450', 'fill-opacity': 0.045 },
        })
        map.addLayer({
            id: 'pa-radius-casing',
            type: 'line',
            source: 'pa-radius',
            paint: { 'line-color': '#fff', 'line-width': 3 },
        })
        map.addLayer({
            id: 'pa-radius-line',
            type: 'line',
            source: 'pa-radius',
            paint: { 'line-color': '#245b45', 'line-width': 1.5, 'line-dasharray': [5, 3] },
        })
        syncVisibility()
        syncOpacity()
    }

    function syncVisibility() {
        const map = readyMap()
        if (!map) return
        const visible = !props.comparison?.points.length && props.showRadius && !!props.analysisArea
        for (const id of layerFillGroups.radius) setVisibility(map, id, visible)
    }

    function syncOpacity() {
        const map = readyMap()
        if (!map) return
        for (const id of ['pa-radius-casing', 'pa-radius-line']) {
            if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', props.geometryStale ? .62 : 1)
        }
    }

    function updateArea(id: string, area: Polygon | null) {
        readyMap()?.getSource<GeoJSONSource>(id)?.setData(areaFeature(area))
    }

    watch(() => props.draft.draftArea, area => updateArea('pa-draft-radius', area))
    watch(() => props.analysisArea, area => updateArea('pa-radius', area))
    watch([() => !!props.analysisArea, () => props.showRadius, () => !!props.comparison?.points.length], syncVisibility)
    watch(() => props.geometryStale, syncOpacity)
    watch(() => props.showServiceBoundary, visible => {
        const map = readyMap()
        if (map) for (const id of serviceBoundaryLayers) setVisibility(map, id, visible)
    })
    return { addBoundary, addRadii }
}
