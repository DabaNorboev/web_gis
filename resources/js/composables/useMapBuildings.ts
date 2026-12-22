import { computed, watch, type Ref } from 'vue'
import type { ExpressionSpecification, GeoJSONSource, Map as MapLibreMap } from 'maplibre-gl'
import { useBuildingStatistics } from '@/composables/useBuildingStatistics'
import { buildingCategoryLayer, buildingColorExpression, buildingsMinZoom, emptyBuildings,
    firstLabelLayer, vectorBasemapSourceId, type BuildingCategory, type BuildingScope } from '@/utils/buildingMap'
import type { AnalysisPoint, MapDraft } from '@/place-analysis'
import type { Polygon } from 'geojson'
import type { MapTheme } from '@/utils/mapTheme'

const buildingsLayerId = 'pa-buildings-3d'
const categorizedBuildings3dLayer = 'pa-categorized-buildings-3d'
const categorizedHeight: ExpressionSpecification = ['number', ['get', 'height_m'], -1]
const categorizedBase: ExpressionSpecification = ['number', ['get', 'base_m'], -1]
const hasCategorizedVolume: ExpressionSpecification = ['all', ['>=', categorizedBase, 0], ['>', categorizedHeight, categorizedBase]]
const buildingsColors: Record<MapTheme, string> = { streets: '#aea396', dark: '#657589' }

interface BuildingView {
    draft: Pick<MapDraft, 'pickMode' | 'moveMode'>
    hasSelection: boolean
    analysisArea: Polygon | null
    geometryStale: boolean
    center: AnalysisPoint
    radius: number
    coveredBottom?: number
}

function buildingScope(instance: MapLibreMap, props: BuildingView): BuildingScope | null {
    if (props.draft.pickMode || props.draft.moveMode) return null
    if (props.hasSelection) {
        if (!props.analysisArea || props.geometryStale) return null
        return { scope: 'circle', lon: props.center.lon, lat: props.center.lat, radius_m: props.radius }
    }
    const { clientWidth: width, clientHeight: height } = instance.getContainer()
    const bottom = height - (props.coveredBottom ?? 0)
    if (width <= 0 || bottom <= 0) return null

    const pixels: [number, number][] = [[0, 0], [width, 0], [0, bottom], [width, bottom]]
    const corners = pixels.map(pixel => instance.unproject(pixel))
    const x = corners.map(point => point.lng), y = corners.map(point => point.lat)
    return { scope: 'viewport', west: Math.min(...x), south: Math.min(...y),
        east: Math.max(...x), north: Math.max(...y), corners: corners.map(point => [point.lng, point.lat]) }
}

export function useMapBuildings(
    getMap: () => MapLibreMap | null,
    terrainEnabled: Readonly<Ref<boolean>>,
    theme: Readonly<Ref<MapTheme>>,
    enabled: Readonly<Ref<boolean>>,
    selected: Readonly<Ref<BuildingCategory[]>>,
    props: BuildingView,
) {
    const { buildingResult, buildingStatus, buildingRetryable, retryBuildings: retryStatistics, update: updateStatistics } = useBuildingStatistics()
    function retryBuildings() {
        retryStatistics(syncBuildingCategories)
    }
    watch(buildingResult, result => {
        const source = getMap()?.getSource(buildingCategoryLayer) as GeoJSONSource | undefined
        source?.setData(result?.geometry ?? emptyBuildings)
    }, { flush: 'sync' })
    const categorizedVolumes = computed(() => {
        const features = buildingResult.value?.geometry.features
        return enabled.value && features?.length ? features : null
    })

    function syncBuildingCategories() {
        const instance = getMap()
        if (!instance) return
        if (!instance.getSource(buildingCategoryLayer)) return
        const active = enabled.value
        updateStatistics(active ? buildingScope(instance, props) : null, active)
    }

    // Shadow time changes must not reload building statistics.
    watch([
        enabled, () => props.hasSelection,
        () => props.analysisArea, () => props.geometryStale, () => props.center.lon, () => props.center.lat,
        () => props.radius, () => props.coveredBottom, () => props.draft.pickMode, () => props.draft.moveMode,
    ], syncBuildingCategories)

    const volumeColor = computed(() => buildingColorExpression(selected.value, buildingsColors[theme.value]))
    function flatFilter(volumes: boolean): ExpressionSpecification {
        const visible: ExpressionSpecification = ['in', ['get', 'category'], ['literal', selected.value]]
        return volumes ? ['all', visible, ['!', hasCategorizedVolume]] : visible
    }
    watch(selected, () => {
        const map = getMap()
        if (map?.getLayer(buildingCategoryLayer)) {
            map.setFilter(buildingCategoryLayer, flatFilter(map.getLayoutProperty(categorizedBuildings3dLayer, 'visibility') === 'visible'))
        }
    })
    watch(volumeColor, color => {
        const map = getMap()
        if (map?.getLayer(categorizedBuildings3dLayer)) map.setPaintProperty(categorizedBuildings3dLayer, 'fill-extrusion-color', color)
    })

    function addBuildingCategories(instance: MapLibreMap) {
        instance.addSource(buildingCategoryLayer, { type: 'geojson', data: buildingResult.value?.geometry ?? emptyBuildings })
        instance.addLayer({ id: buildingCategoryLayer, type: 'fill', source: buildingCategoryLayer,
            filter: flatFilter(false),
            paint: { 'fill-color': buildingColorExpression(), 'fill-opacity': .72, 'fill-outline-color': buildingColorExpression() },
        }, firstLabelLayer(instance))
        instance.addLayer({
            id: categorizedBuildings3dLayer, type: 'fill-extrusion', source: buildingCategoryLayer,
            minzoom: buildingsMinZoom, layout: { visibility: 'none' }, filter: hasCategorizedVolume,
            paint: {
                'fill-extrusion-color': volumeColor.value,
                'fill-extrusion-height': categorizedHeight,
                'fill-extrusion-base': categorizedBase,
                'fill-extrusion-opacity': .88,
            },
        }, firstLabelLayer(instance))
        syncBuildingCategories()
    }

    function syncBuildingsVisibility() {
        const map = getMap()
        if (!map?.getLayer(categorizedBuildings3dLayer)) return
        // Use camera zoom because terrain can adjust the rendering zoom.
        const showVolume = terrainEnabled.value && map.getZoom() >= buildingsMinZoom
        const showCategories = showVolume && !!categorizedVolumes.value
        const visibility = showCategories ? 'visible' : 'none'
        if (map.getLayoutProperty(categorizedBuildings3dLayer, 'visibility') !== visibility) {
            map.setFilter(buildingCategoryLayer, flatFilter(showCategories))
            map.setLayoutProperty(categorizedBuildings3dLayer, 'visibility', visibility)
        }
        const basemapVisibility = showVolume && !showCategories ? 'visible' : 'none'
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
    watch(categorizedVolumes, syncBuildingsVisibility)
    watch(theme, value => {
        const map = getMap()
        if (map?.getLayer(buildingsLayerId)) map.setPaintProperty(buildingsLayerId, 'fill-extrusion-color', buildingsColors[value])
    })

    return {
        buildingResult, buildingStatus, buildingRetryable, retryBuildings, categorizedVolumes,
        addBuildingCategories, syncBuildingCategories, syncBuildingsVisibility,
    }
}
