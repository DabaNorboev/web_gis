import { watch, type Ref } from 'vue'
import type { ExpressionSpecification, Map as MapLibreMap } from 'maplibre-gl'
import { buildingsMinZoom, firstLabelLayer, vectorBasemapSourceId } from '@/utils/buildingMap'
import type { MapTheme } from '@/utils/mapTheme'

const buildingsLayerId = 'pa-buildings-3d'
const buildingsColors: Record<MapTheme, string> = { streets: '#aea396', dark: '#657589' }

export function useMapBuildings(
    getMap: () => MapLibreMap | null,
    terrainEnabled: Readonly<Ref<boolean>>,
    theme: Readonly<Ref<MapTheme>>,
) {
    function syncBuildingsVisibility() {
        const map = getMap()
        if (!map?.getLayer(buildingsLayerId)) return
        // Use camera zoom because terrain can adjust the rendering zoom.
        const showVolume = terrainEnabled.value && map.getZoom() >= buildingsMinZoom
        const basemapVisibility = showVolume ? 'visible' : 'none'
        if (map.getLayer(buildingsLayerId) && map.getLayoutProperty(buildingsLayerId, 'visibility') !== basemapVisibility) {
            map.setLayoutProperty(buildingsLayerId, 'visibility', basemapVisibility)
        }
    }

    function addBuildingsLayer(instance: MapLibreMap) {
        if (!instance.getSource(vectorBasemapSourceId)) return

        const height: ExpressionSpecification = ['number', ['get', 'render_height'], -1]
        const base: ExpressionSpecification = ['number', ['get', 'render_min_height'], -1]
        const before = firstLabelLayer(instance)
        instance.addLayer({
            id: buildingsLayerId,
            type: 'fill-extrusion',
            source: vectorBasemapSourceId,
            'source-layer': 'building',
            minzoom: buildingsMinZoom,
            layout: { visibility: 'none' },
            filter: [
                'all',
                ['!', ['in', ['to-string', ['get', 'hide_3d']], ['literal', ['true', '1']]]],
                ['>=', base, 0],
                ['>', height, base],
            ],
            paint: {
                'fill-extrusion-color': buildingsColors[theme.value],
                'fill-extrusion-height': height,
                'fill-extrusion-base': base,
                'fill-extrusion-opacity': .88,
            },
        }, before ?? 'pa-radius-fill')
    }

    // Install/remove the extrusion layer in the same turn as the terrain change, before camera events.
    watch(terrainEnabled, active => {
        const map = getMap()
        if (!map) return
        if (active) addBuildingsLayer(map)
        else if (map.getLayer(buildingsLayerId)) map.removeLayer(buildingsLayerId)
        syncBuildingsVisibility()
    }, { flush: 'sync' })
    watch(theme, value => {
        const map = getMap()
        if (map?.getLayer(buildingsLayerId)) map.setPaintProperty(buildingsLayerId, 'fill-extrusion-color', buildingsColors[value])
    })

    return { syncBuildingsVisibility }
}
