import { computed, onBeforeUnmount, ref, type Ref } from 'vue'
import type { Map as MapLibreMap, MapSourceDataEvent, StyleSpecification, VectorTileSource } from 'maplibre-gl'
import basemap from '@/maps/basemap.json'
import { themedBasemap, type MapTheme } from '@/utils/mapTheme'
import { vectorBasemapSourceId } from '@/utils/buildingMap'

export function baseStyle(): StyleSpecification {
    const style = basemap as unknown as StyleSpecification
    // Preserve street and landmark labels while keeping basemap symbols distinct from analysis data.
    const orientationLabels = ['park-local', 'poi_cultural', 'poi_attraction']
    const layers = style.layers.flatMap(layer => {
        if (layer.id.endsWith('_oneway') || layer.id === 'road_oneway_opposite') return []
        if (layer.type !== 'symbol' || layer['source-layer'] !== 'poi') return [layer]
        if (!orientationLabels.includes(layer.id)) return []
        const layout = { ...layer.layout }
        delete layout['icon-image']
        return [{ ...layer, layout }]
    })
    return { ...style, layers, sprite: new URL(String(style.sprite), window.location.href).href }
}

export function useVectorBasemap(
    getMap: () => MapLibreMap | null, mapReady: Ref<boolean>, theme: Ref<MapTheme>, focusMap: () => void,
) {
    const mapStatus = ref<'loading' | 'ready' | 'error'>('loading')
    const mapStatusText = computed(() => mapStatus.value === 'error'
        ? 'Подложка карты недоступна.'
        : mapReady.value ? 'Загрузка подложки…' : 'Загрузка карты…')
    let basemapRetryTimer: ReturnType<typeof setTimeout> | undefined
    const retriedBasemapTiles = new WeakSet<NonNullable<MapSourceDataEvent['tile']>>()
    const pendingBasemapRetries = new Map<string, { z: number; x: number; y: number }>()
    let statusTimer: ReturnType<typeof setTimeout> | undefined

    function retryBasemapTile(tile: NonNullable<MapSourceDataEvent['tile']>) {
        if (retriedBasemapTiles.has(tile)) return
        retriedBasemapTiles.add(tile)
        const id = tile.tileID.canonical
        pendingBasemapRetries.set(id.key, id)
        basemapRetryTimer ??= setTimeout(() => {
            const tiles = [...pendingBasemapRetries.values()]
            basemapRetryTimer = undefined
            pendingBasemapRetries.clear()
            // MapLibre refreshes only matching tiles that are still in view.
            getMap()?.refreshTiles(vectorBasemapSourceId, tiles)
        }, 750)
    }

    function startMapLoading() {
        clearTimeout(statusTimer)
        mapStatus.value = 'loading'
        statusTimer = setTimeout(() => { mapStatus.value = 'error' }, 8000)
    }

    function syncBasemapStatus() {
        const map = getMap()
        if (!map || !mapReady.value) return
        // The style can be ready before this viewport has any vector tiles.
        // Include cached fallback tiles. A vector 404 is marked loaded by MapLibre
        // with no payload, unlike a successful vector tile with no features.
        const tiles = map.style.tileManagers[vectorBasemapSourceId]
        if (!tiles || tiles.getRenderableIds().some(id => tiles.getTileByID(id)?.latestFeatureIndex?.rawTileData)) {
            if (mapStatus.value !== 'ready') {
                clearTimeout(statusTimer)
                mapStatus.value = 'ready'
            }
        } else if (mapStatus.value === 'ready') {
            startMapLoading()
        }
    }

    function retryMapLoading() {
        const map = getMap()
        if (!map) return
        focusMap()
        startMapLoading()
        if (!mapReady.value) {
            map.setStyle(themedBasemap(baseStyle(), theme.value), { diff: false })
            return
        }
        const source = map.getSource<VectorTileSource>(vectorBasemapSourceId)
        if (source?.url) source.setUrl(source.url)
        else if (source) map.refreshTiles(vectorBasemapSourceId)
    }

    function onBasemapError(sourceId: string | undefined, tile: MapSourceDataEvent['tile'], error: unknown) {
        const status = (error as { status?: number }).status
        if (sourceId === vectorBasemapSourceId && tile && (status === undefined || status >= 500)) {
            retryBasemapTile(tile)
        }
    }

    onBeforeUnmount(() => {
        clearTimeout(basemapRetryTimer)
        pendingBasemapRetries.clear()
        clearTimeout(statusTimer)
    })

    return { mapStatus, mapStatusText, startMapLoading, syncBasemapStatus, retryMapLoading, onBasemapError }
}
