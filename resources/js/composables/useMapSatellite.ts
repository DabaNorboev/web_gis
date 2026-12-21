import { computed, reactive, watch } from 'vue'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Polygon } from 'geojson'
import type { SatelliteMode } from '@/place-analysis'
import type { SatelliteLayerKey, SatelliteRasterSource } from '@/types/placeAnalysis'
import { setVisibility } from '@/utils/analysisLayerOrder'
import { satelliteClipLayers } from '@/utils/satelliteClip'

export interface SatelliteOverlay {
    ndviColors?: string
    visible: boolean
    mode: SatelliteMode
    scope: 'territory' | 'circle'
    opacity: number
    layers: Partial<Record<SatelliteLayerKey, SatelliteRasterSource>> | null
}

interface SatelliteLayer {
    satellite: SatelliteOverlay
    analysisArea: Polygon | null
}

export function useMapSatellite(readyMap: () => MapLibreMap | null, props: SatelliteLayer, applyLayerOrder: () => void) {
    const failedSources = reactive(new Set<string>())
    const rasterError = computed(() => failedSources.size > 0)
    const rasterLayers: Record<SatelliteLayerKey, { source: string; layer: string }> = {
        'true-color': { source: '', layer: 'pa-satellite-true-color-raster' },
        ndvi: { source: '', layer: 'pa-satellite-ndvi-raster' },
    }
    const rasterKeys = Object.keys(rasterLayers) as SatelliteLayerKey[]
    const descriptors = new Map<SatelliteLayerKey, SatelliteRasterSource>()
    let rasterGeneration = 0
    let lastColors = ''
    function removeSatelliteRaster(map: MapLibreMap, key: SatelliteLayerKey) {
        const { source, layer } = rasterLayers[key]
        if (map.getLayer(layer)) map.removeLayer(layer)
        failedSources.delete(source)
        if (source && map.getSource(source)) map.removeSource(source)
        rasterLayers[key].source = ''
    }
    function syncSatelliteRasters(initial = false) {
        const map = readyMap()
        if (!map) return
        if (!props.satellite.visible) failedSources.clear()
        const next = props.satellite.layers ?? {}
        const colors = props.satellite.ndviColors ?? ''
        let changed = false
        for (const key of rasterKeys) {
            const descriptor = next[key]
            const filterable = key === 'ndvi'
            if (descriptors.get(key) === descriptor && (!descriptor || !filterable || colors === lastColors)) continue
            changed = true
            removeSatelliteRaster(map, key)
            descriptors.delete(key)
            if (!descriptor) continue
            descriptors.set(key, descriptor)
            rasterGeneration++
            const layer = rasterLayers[key].layer
            const source = `pa-satellite-${key}-${rasterGeneration}`
            rasterLayers[key].source = source
            map.addSource(source, {
                type: 'raster', tiles: filterable && colors
                    ? descriptor.tiles.map(path => 'placelens-ndvi://filter/' + colors + path) : descriptor.tiles,
                bounds: descriptor.bounds, tileSize: descriptor.tileSize,
                minzoom: descriptor.minzoom, maxzoom: descriptor.maxzoom, scheme: descriptor.scheme,
                attribution: descriptor.attribution,
            })
            map.addLayer({
                id: layer, type: 'raster', source,
                paint: {
                    'raster-opacity': Math.max(0, Math.min(1, props.satellite.opacity)),
                    'raster-fade-duration': 0,
                    'raster-resampling': key === 'true-color' ? 'linear' : 'nearest',
                },
            })
        }
        lastColors = colors
        const active = props.satellite.mode === 'ndvi' ? 'ndvi' : 'true-color'
        for (const key of rasterKeys) {
            const { layer } = rasterLayers[key]
            if (!map.getLayer(layer)) continue
            const visible = props.satellite.visible && active === key
            setVisibility(map, layer, visible)
            map.setPaintProperty(layer, 'raster-opacity', Math.max(0, Math.min(1, props.satellite.opacity)))
        }
        if (changed || initial) applyLayerOrder()
        else map.triggerRepaint()
    }

    function addSatelliteClips(map: MapLibreMap) {
        for (const layer of satelliteClipLayers(() => ({ enabled: props.satellite.scope === 'circle' && props.satellite.visible && !!props.satellite.layers, area: props.analysisArea }))) map.addLayer(layer)
    }

    function onRasterError(sourceId?: string) {
        if (props.satellite.visible && sourceId && Object.values(rasterLayers).some(layer => layer.source === sourceId)) failedSources.add(sourceId)
    }

    watch([
        () => props.satellite.visible, () => props.satellite.mode, () => props.satellite.scope,
        () => props.satellite.ndviColors, () => props.satellite.opacity, () => props.satellite.layers,
    ], () => syncSatelliteRasters())


    return { rasterError, syncSatelliteRasters, addSatelliteClips, onRasterError }
}
