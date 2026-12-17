import { computed, reactive, watch } from 'vue'
import type { Map as MapLibreMap } from 'maplibre-gl'
import type { Polygon } from 'geojson'
import type { SatelliteMode } from '@/place-analysis'
import type { NdviCorners, SatelliteLayerKey, SatelliteRasterSource } from '@/types/placeAnalysis'
import { setVisibility } from '@/utils/analysisLayerOrder'
import { satelliteClipLayers } from '@/utils/satelliteClip'

export interface DateSwipeOverlay {
    left: SatelliteRasterSource
    right: SatelliteRasterSource
    fraction: number
}

interface ClassRaster {
    width: number
    height: number
    coordinates: NdviCorners
    cells: string
    colors: string[]
}

function classCanvas(raster: ClassRaster) {
    const canvas = document.createElement('canvas')
    canvas.width = raster.width
    canvas.height = raster.height
    const context = canvas.getContext('2d')
    if (!context) return null
    const pixels = context.createImageData(canvas.width, canvas.height)
    const palette = raster.colors.map(color => color ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)).concat(255) : null)
    for (let i = 0; i < raster.cells.length; i++) {
        const color = palette[raster.cells.charCodeAt(i) - 49]
        if (color) pixels.data.set(color, i * 4)
    }
    context.putImageData(pixels, 0, 0)
    return canvas
}

export interface SatelliteOverlay {
    classes?: ClassRaster | null
    ndviColors?: string
    dateSwipe?: DateSwipeOverlay | null
    comparisonRasters: readonly { letter: string; area: Polygon; raster: SatelliteRasterSource }[]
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
    const comparedRasters = computed(() => ({
        a: props.satellite.comparisonRasters?.find(item => item.letter === 'А'),
        b: props.satellite.comparisonRasters?.find(item => item.letter === 'Б'),
    }))
    const failedSources = reactive(new Set<string>())
    const rasterError = computed(() => failedSources.size > 0)
    type RasterLayerKey = SatelliteLayerKey | 'comparison-a' | 'comparison-b' | 'date-left' | 'date-right'
    const rasterLayers: Record<RasterLayerKey, { source: string; layer: string }> = {
        'true-color': { source: '', layer: 'pa-satellite-true-color-raster' },
        ndvi: { source: '', layer: 'pa-satellite-ndvi-raster' },
        'date-left': { source: '', layer: 'pa-ndvi-date-left-raster' },
        'date-right': { source: '', layer: 'pa-ndvi-date-right-raster' },
        'comparison-a': { source: '', layer: 'pa-comparison-a-raster' },
        'comparison-b': { source: '', layer: 'pa-comparison-b-raster' },
    }
    const rasterKeys = Object.keys(rasterLayers) as RasterLayerKey[]
    const descriptors = new Map<RasterLayerKey, SatelliteRasterSource>()
    let rasterGeneration = 0
    let lastColors = ''
    let lastClasses: ClassRaster | null = null
    const classLayer = 'pa-ndvi-classes-raster'

    function syncClasses(map: MapLibreMap) {
        const raster = props.satellite.classes ?? null
        const changed = raster !== lastClasses || !!raster && !map.getLayer(classLayer)
        if (changed) {
            lastClasses = raster
            failedSources.delete(classLayer)
            if (map.getLayer(classLayer)) map.removeLayer(classLayer)
            if (map.getSource(classLayer)) map.removeSource(classLayer)
            if (raster) {
                const canvas = classCanvas(raster)
                if (!canvas) {
                    failedSources.add(classLayer)
                    return true
                }
                map.addSource(classLayer, { type: 'canvas', canvas, coordinates: raster.coordinates, animate: false })
                map.addLayer({ id: classLayer, type: 'raster', source: classLayer,
                    paint: { 'raster-fade-duration': 0, 'raster-resampling': 'nearest' } })
            }
        }
        if (raster) map.setPaintProperty(classLayer, 'raster-opacity', props.satellite.opacity)
        return changed
    }

    function removeSatelliteRaster(map: MapLibreMap, key: RasterLayerKey) {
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
        const swipe = props.satellite.dateSwipe
        const next = { ...props.satellite.layers, 'comparison-a': comparedRasters.value.a?.raster, 'comparison-b': comparedRasters.value.b?.raster,
            'date-left': swipe?.left, 'date-right': swipe?.right }
        const colors = props.satellite.ndviColors ?? ''
        let changed = syncClasses(map)
        for (const key of rasterKeys) {
            const descriptor = next[key]
            const filterable = key === 'ndvi' || key === 'date-left' || key === 'date-right'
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
            const visible = props.satellite.visible && (swipe ? key === 'date-left' || key === 'date-right'
                : active === key || key === 'comparison-a' || key === 'comparison-b')
            setVisibility(map, layer, visible)
            map.setPaintProperty(layer, 'raster-opacity', Math.max(0, Math.min(1, props.satellite.opacity)))
        }
        if (changed || initial) applyLayerOrder()
        else map.triggerRepaint()
    }

    function addSatelliteClips(map: MapLibreMap) {
        for (const layer of satelliteClipLayers(() => ({ enabled: props.satellite.scope === 'circle' && props.satellite.visible && !!(props.satellite.layers || props.satellite.classes), area: props.analysisArea }))) map.addLayer(layer)
        for (const side of ['left', 'right'] as const) {
            for (const layer of satelliteClipLayers(() => {
                const swipe = props.satellite.dateSwipe
                const territory = props.satellite.scope === 'territory'
                return { enabled: props.satellite.visible && !!swipe, area: territory ? null : props.analysisArea,
                    allowOutsideArea: territory, swipe: swipe ? { side, fraction: swipe.fraction } : undefined }
            }, `pa-ndvi-date-${side}-clip`)) map.addLayer(layer)
        }
        for (const side of ['a', 'b'] as const) {
            for (const layer of satelliteClipLayers(() => ({
                enabled: props.satellite.visible && !!comparedRasters.value[side],
                area: comparedRasters.value[side]?.area ?? null,
                exclude: side === 'b' ? comparedRasters.value.a?.area : undefined,
            }), `pa-comparison-${side}-clip`)) map.addLayer(layer)
        }
    }

    function onRasterError(sourceId?: string) {
        if (props.satellite.visible && sourceId && (sourceId === classLayer || Object.values(rasterLayers).some(layer => layer.source === sourceId))) failedSources.add(sourceId)
    }

    watch([
        () => props.satellite.classes, () => props.satellite.visible, () => props.satellite.mode, () => props.satellite.scope,
        () => props.satellite.ndviColors, () => props.satellite.opacity, () => props.satellite.layers, () => props.satellite.comparisonRasters,
        () => props.satellite.dateSwipe?.left, () => props.satellite.dateSwipe?.right,
    ], () => syncSatelliteRasters())

    watch(() => props.satellite.dateSwipe?.fraction, () => readyMap()?.triggerRepaint())

    return { rasterError, syncSatelliteRasters, addSatelliteClips, onRasterError }
}
