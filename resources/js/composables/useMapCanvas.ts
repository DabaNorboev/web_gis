import { onMounted, onUnmounted, ref, watch, type Ref } from 'vue'
import {
    Map as MapLibreMap,
    ScaleControl,
    setWorkerUrl,
    type MapSourceDataEvent,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import '@/maps/ndviFilter'
import { baseStyle, useVectorBasemap } from '@/composables/useVectorBasemap'
import { useImageryBasemap } from '@/composables/useImageryBasemap'
import { applyBasemapTheme, themedBasemap } from '@/utils/mapTheme'
import type { AnalysisPoint } from '@/place-analysis'
import { firstLabelLayer } from '@/utils/buildingMap'
import { scaleControlWidth } from './useMapCamera'
import { useMapTheme } from './useMapTheme'

setWorkerUrl(workerUrl)

interface CanvasEvents {
    center(): AnalysisPoint
    bind(map: MapLibreMap): void
    ready(map: MapLibreMap): void
    source(event: MapSourceDataEvent): void
    rasterError(sourceId?: string): void
    resize(): void
}

export function useMapCanvas(container: Ref<HTMLElement | null>, events: CanvasEvents) {
    const { theme, setTheme: setMapTheme } = useMapTheme()
    const imageryAttributionTarget = ref<HTMLElement | null>(null)
    let map: MapLibreMap | null = null
    const mapReady = ref(false)
    const { mapStatus, mapStatusText, startMapLoading, syncBasemapStatus, retryMapLoading, onBasemapError } =
        useVectorBasemap(() => map, mapReady, theme, focusMap)
    const imageryBasemap = useImageryBasemap({
        map: () => map,
        replacedBaseLayers: () => baseStyle().layers.filter(layer => layer.id !== 'road_label').map(layer => layer.id),
        // Anchor inside the basemap. getStyle() omits the custom layers masking NDVI.
        beforeLayer: instance => firstLabelLayer(instance) ?? baseStyle().layers.at(-1)?.id,
    })
    const { mode: basemapMode, imagery, error: basemapError, select: selectBasemap } = imageryBasemap
    const readyMap = () => mapReady.value ? map : null
    let resizeObserver: ResizeObserver | null = null
    function focusMap() {
        container.value?.focus({ preventScroll: true })
    }

    function showCity(point: AnalysisPoint) {
        map?.jumpTo({ center: [point.lon, point.lat], zoom: 12 })
        focusMap()
    }

    function initMap() {
        if (!container.value || map) return
        const center = events.center()
        map = new MapLibreMap({
            container: container.value,
            style: themedBasemap(baseStyle(), theme.value),
            center: [center.lon, center.lat],
            zoom: 12.5,
            pitch: 0,
            maxPitch: 0,
            bearing: 0,
            attributionControl: { compact: false },
            locale: { 'ScaleControl.Meters': 'м', 'ScaleControl.Kilometers': 'км' },
        })
        startMapLoading()
        map.addControl(new ScaleControl({ maxWidth: scaleControlWidth, unit: 'metric' }), 'bottom-left')
        imageryAttributionTarget.value = container.value.querySelector('.maplibregl-ctrl-bottom-right')
        map.on('moveend', imageryBasemap.onMoveEnd)
        events.bind(map)
        map.on('style.load', () => {
            if (!map || mapReady.value) return
            mapReady.value = true
            startMapLoading()
            applyBasemapTheme(map, baseStyle(), theme.value)
            events.ready(map)
        })
        map.on('render', syncBasemapStatus)
        map.on('sourcedata', event => {
            imageryBasemap.onSourceData(event)
            events.source(event)
        })
        map.on('error', event => {
            const { sourceId, tile } = event as typeof event & Partial<Pick<MapSourceDataEvent, 'sourceId' | 'tile'>>
            imageryBasemap.onError({ sourceId })
            events.rasterError(sourceId)
            onBasemapError(sourceId, tile, event.error)
        })
        if (typeof ResizeObserver !== 'undefined') {
            resizeObserver = new ResizeObserver(() => {
                map?.resize()
                events.resize()
            })
            resizeObserver.observe(container.value)
        }
    }

    watch(theme, value => {
        if (!map || !mapReady.value) return
        applyBasemapTheme(map, baseStyle(), value)
        map.triggerRepaint()
    })

    onMounted(initMap)
    onUnmounted(() => {
        imageryBasemap.dispose()
        resizeObserver?.disconnect()
        resizeObserver = null
        map?.remove()
        map = null
        mapReady.value = false
    })

    return {
        theme, setMapTheme, basemapMode, imagery, basemapError, selectBasemap, imageryAttributionTarget,
        mapStatus, mapStatusText, retryMapLoading, mapReady, readyMap, getMap: () => map, focusMap, showCity,
    }
}
