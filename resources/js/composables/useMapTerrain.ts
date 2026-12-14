import { onBeforeUnmount, ref } from 'vue'
import type { Map as MapLibreMap, MapSourceDataEvent } from 'maplibre-gl'
import type { AnalysisPoint } from '@/types/placeAnalysis'

const terrainSourceId = 'pa-terrain'

export function useMapTerrain(
    getMap: () => MapLibreMap | null,
    place: () => { center: AnalysisPoint; bounds: [number, number, number, number] | null; focus: boolean },
    fitPlace: () => void,
) {
    const terrainEnabled = ref(false)
    const terrainError = ref(false)
    let terrainLoadTimer: ReturnType<typeof setTimeout> | undefined

    function onSourceData(event: MapSourceDataEvent) {
        if (event.sourceId === terrainSourceId && event.tile?.dem) clearTerrainLoadTimer()
    }

    function clearTerrainLoadTimer() {
        clearTimeout(terrainLoadTimer)
        terrainLoadTimer = undefined
    }

    function setTerrainMode(enabled: boolean) {
        const map = getMap()
        if (!map || terrainEnabled.value === enabled) return
        map.stop()
        const center = map.getCenter()
        const zoom = map.getZoom()
        const bearing = map.getBearing()

        terrainError.value = false
        clearTerrainLoadTimer()
        if (enabled) {
            map.addSource(terrainSourceId, {
                type: 'raster-dem',
                tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
                encoding: 'terrarium',
                tileSize: 256,
                maxzoom: 15,
                attribution: '<a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener noreferrer">Рельеф AWS Terrain Tiles</a> · USGS · NOAA',
            })
            map.setMaxPitch(60)
            map.setTerrain({ source: terrainSourceId, exaggeration: 1.5 })
            terrainEnabled.value = true
            const initial = place()
            terrainLoadTimer = setTimeout(() => {
                setTerrainMode(false)
                const current = place()
                if (current.center === initial.center && current.bounds === initial.bounds) {
                    map.jumpTo({ center, zoom, bearing })
                }
                terrainError.value = true
            }, 8000)
            map.jumpTo({ center: initial.focus ? [initial.center.lon, initial.center.lat] : center, zoom, pitch: 55 })
            if (initial.focus && initial.bounds) fitPlace()
        } else {
            terrainEnabled.value = false
            map.setTerrain(null)
            map.removeSource(terrainSourceId)
            map.jumpTo({ center, zoom, pitch: 0 })
            map.setMaxPitch(0)
        }
    }

    onBeforeUnmount(clearTerrainLoadTimer)
    return { terrainEnabled, terrainError, setTerrainMode, onSourceData }
}
