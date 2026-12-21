<script setup lang="ts">
import MapViewSettings from '@/components/place-analysis/MapViewSettings.vue'
import BuildingShadowControls from '@/components/place-analysis/BuildingShadowControls.vue'
import { useMapTheme } from '@/composables/useMapTheme'
import { currentShadowDate } from '@/utils/buildingShadows'
import { useBuildingPreferences } from '@/composables/useAnalysisPreferences'
import MapPoiGroupList from './MapPoiGroupList.vue'
import MapToolbar from './MapToolbar.vue'
import { panelOptions } from './asyncPanel'
import { computed, defineAsyncComponent, useTemplateRef, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import MapAlert from './MapAlert.vue'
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
import googleMapsLogo from '@/maps/google-maps-attribution.png'
import { useImageryBasemap } from '@/composables/useImageryBasemap'
import { applyBasemapTheme, themedBasemap } from '@/utils/mapTheme'
import {
    type MapDraft,
    type AnalysisLayer,
    type AnalysisPoint,
} from '@/place-analysis'
import { useMapAreas } from '@/composables/useMapAreas'
import { orderAnalysisLayers } from '@/utils/analysisLayerOrder'
import { useMapPlaceMarkers } from '@/composables/useMapPlaceMarkers'
import { useMapSatellite, type SatelliteOverlay } from '@/composables/useMapSatellite'
import { addAddressLayers, useMapAddressPreview } from '@/composables/useMapAddressPreview'
import type { AddressSearchPreview } from '@/utils/addressMap'
import type { Polygon } from 'geojson'
import { useMapTerrain } from '@/composables/useMapTerrain'
import { useMapBuildings } from '@/composables/useMapBuildings'
import { useMapBuildingShadows } from '@/composables/useMapBuildingShadows'
import { firstLabelLayer, vectorBasemapSourceId } from '@/utils/buildingMap'
import { addWindLayers, useMapAir, type AirOverlay } from '@/composables/useMapAir'
import { useMapCamera, scaleControlWidth } from '@/composables/useMapCamera'
import { addPoiLayers, useMapPois, type PoiOverlay } from '@/composables/useMapPois'

const props = withDefaults(defineProps<{
    objects: PoiOverlay
    highlightedStation: string | null
    air: AirOverlay
    satellite: SatelliteOverlay
    hasSelection: boolean
    addressPreview?: AddressSearchPreview | null
    showPlacePin?: boolean
    geometryStale?: boolean
    center: AnalysisPoint
    bottomInset?: () => number
    coveredBottom?: number
    radius: number
    analysisArea?: Polygon | null
    analysisBounds?: [number, number, number, number] | null
    showRadius: boolean
    showServiceBoundary: boolean
    layerOrder: AnalysisLayer[]
    draft: MapDraft
}>(), { showPlacePin: true, geometryStale: false, analysisArea: null, analysisBounds: null, addressPreview: null })

const emit = defineEmits<{ 'select-point': [point: AnalysisPoint]; 'drag-point': [point: AnalysisPoint]; 'select-station': [id: string]; 'highlight-station': [id: string | null, source: 'pointer' | 'focus']; 'select-poi': [id: string]; 'highlight-poi': [id: string | null, source: 'pointer' | 'focus']; 'cancel-pick': []; 'highlight-address': [id: string | null, source: 'pointer' | 'focus']; 'select-address': [id: string]; 'retry-satellite': []; 'open-wind': [] }>()
const toolbar = useTemplateRef<InstanceType<typeof MapToolbar>>('toolbar')
const { theme, setTheme: setMapTheme } = useMapTheme()
const { buildingShadowsEnabled } = useBuildingPreferences()
const buildingShadowDate = ref(currentShadowDate())
const buildingShadowTime = ref('12:00')

const container = ref<HTMLElement | null>(null)
const imageryAttributionTarget = ref<HTMLElement | null>(null)
const serviceBoundaryUrl = new URL('../../../gis/krasnoyarsk-boundary.geojson', import.meta.url).href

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
const { visibleStationIds, syncVisibleStations, selectedStationElement, syncStationMarkers, syncWind, orderStations } =
    useMapAir(readyMap, props, {
        select: id => emit('select-station', id), openWind: () => emit('open-wind'),
        highlight: (id, source) => emit('highlight-station', id, source),
    })
const { visiblePoiIds, activePoiGroup, poiGroupListId, setPoiGroup, poiPosition,
    syncVisiblePois, syncPoiGeometry, syncPoiMarkers, orderPois } = useMapPois(readyMap, props, {
    select: id => emit('select-poi', id),
    highlight: (id, source) => emit('highlight-poi', id, source),
    focusMap,
})
const { fitContext, fitStation, fitPlace, keepStationClearOfWind, draftCardPosition, positionDraftCard,
    centerPoi, syncZoom, zoomMap, canZoomIn, canZoomOut } =
    useMapCamera(() => map, readyMap, container, props, { selectedStationElement, poiPosition })

function syncVisibleMarkers() {
    syncVisibleStations()
    syncVisiblePois()
}

const { terrainEnabled, terrainError, setTerrainMode, onSourceData: onTerrainSourceData } = useMapTerrain(
    readyMap,
    () => ({ center: props.center, bounds: props.analysisBounds, focus: props.showPlacePin && !props.addressPreview && !props.draft.pendingPoint }),
    fitPlace,
)
const { syncBuildingsVisibility } = useMapBuildings(readyMap, terrainEnabled, theme)
const { buildingShadowHint, buildingShadowDaylight, addBuildingShadows, scheduleBuildingShadows } =
    useMapBuildingShadows(readyMap, () => ({
        enabled: buildingShadowsEnabled.value && terrainEnabled.value && basemapMode.value === 'map',
        date: buildingShadowDate.value,
        time: buildingShadowTime.value,
    }))
let resizeObserver: ResizeObserver | null = null
const { addBoundary, addRadii } = useMapAreas(readyMap, props)
const { restorePendingPoint } = useMapPlaceMarkers(readyMap, props, point => emit('drag-point', point))
const { rasterError, syncSatelliteRasters, addSatelliteClips, onRasterError } = useMapSatellite(readyMap, props, applyLayerOrder)

// Project the same polygon used by the raster mask and constrain the divider
// to the part of its horizontal span visible on the map.

setWorkerUrl(workerUrl)

function applyLayerOrder() {
    if (!map || !mapReady.value) return
    orderAnalysisLayers(map, props.layerOrder)
    orderPois()
    orderStations()
    map.triggerRepaint()
}

function mapKeydown(event: KeyboardEvent) {
    if (!props.draft.pickMode && !props.draft.moveMode && !props.draft.draftMode) return
    const target = event.target
    if (target instanceof HTMLElement && target.closest('button')) return
    if (event.key === 'Enter' && (props.draft.pickMode || props.draft.moveMode)) {
        const center = map?.getCenter()
        if (!center) return
        event.preventDefault()
        event.stopPropagation()
        const point = { lon: center.lng, lat: center.lat }
        if (props.draft.moveMode) emit('drag-point', point)
        else emit('select-point', point)
    } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        emit('cancel-pick')
    }
}

const { syncAddressPreview, spaceAddressMarkers } = useMapAddressPreview(
    readyMap,
    () => props.addressPreview,
    (id, source) => emit('highlight-address', id, source),
    id => emit('select-address', id),
)

function initMap() {
    if (!container.value || map) return
    map = new MapLibreMap({
        container: container.value,
        style: themedBasemap(baseStyle(), theme.value),
        center: [props.center.lon, props.center.lat],
        zoom: 12.5,
        pitch: 0,
        maxPitch: 0,
        bearing: 0,
        attributionControl: { compact: false },
        locale: { 'ScaleControl.Meters': 'м', 'ScaleControl.Kilometers': 'км' },
    })
    startMapLoading()
    syncZoom()
    map.on('zoom', syncZoom)
    map.on('move', positionDraftCard)
    map.addControl(new ScaleControl({ maxWidth: scaleControlWidth, unit: 'metric' }), 'bottom-left')
    imageryAttributionTarget.value = container.value.querySelector('.maplibregl-ctrl-bottom-right')
    map.on('moveend', spaceAddressMarkers)
    map.on('moveend', syncVisibleMarkers)
    map.on('moveend', scheduleBuildingShadows)
    map.on('moveend', imageryBasemap.onMoveEnd)
    map.on('zoom', syncBuildingsVisibility)
    map.on('click', event => {
        if (props.draft.moveMode) return
        if (!props.draft.pickMode && props.addressPreview && map?.getLayer('pa-address-fill')) {
            const ids = new Set(map.queryRenderedFeatures(event.point, { layers: ['pa-address-fill', 'pa-address-point', 'pa-address-outline'] })
                .map(feature => feature.properties?.id as string))
            if (ids.size) {
                const [id] = ids
                if (ids.size === 1 && id) emit('select-address', id)
                return
            }
        }
        if (!props.draft.pickMode && !props.addressPreview && map?.getLayer('pa-poi-fill')) {
            const feature = map.queryRenderedFeatures(event.point, { layers: ['pa-poi-fill'] })[0]
            if (typeof feature?.properties?.id === 'string') { emit('select-poi', feature.properties.id); return }
        }
        emit('select-point', { lon: event.lngLat.lng, lat: event.lngLat.lat })
    })
    map.on('style.load', () => {
        if (!map || mapReady.value) return
        mapReady.value = true
        startMapLoading()
        applyBasemapTheme(map, baseStyle(), theme.value)
        addBoundary(map, serviceBoundaryUrl)
        addAddressLayers(map)
        addPoiLayers(map)
        addWindLayers(map)
        addRadii(map)
        addBuildingShadows(map)
        syncWind()
        addSatelliteClips(map)
        syncPoiGeometry()
        syncSatelliteRasters(true)
        syncPoiMarkers()
        syncStationMarkers()
        syncAddressPreview()
        fitContext()
    })
    map.on('render', syncBasemapStatus)
    map.on('sourcedata', event => {
        imageryBasemap.onSourceData(event)
        if (event.sourceId === vectorBasemapSourceId && buildingShadowsEnabled.value) scheduleBuildingShadows()
        onTerrainSourceData(event)
    })
    map.on('error', event => {
        const { sourceId, tile } = event as typeof event & Partial<Pick<MapSourceDataEvent, 'sourceId' | 'tile'>>
        imageryBasemap.onError({ sourceId })
        onRasterError(sourceId)
        onBasemapError(sourceId, tile, event.error)
    })
    if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
            map?.resize()
            positionDraftCard()
            if (props.objects.showObjects && props.objects.selectedPoi
                && !props.draft.draftMode && !props.draft.moveMode && !props.addressPreview) {
                centerPoi(props.objects.selectedPoi)
            } else fitContext()
            syncVisibleMarkers()
        })
        resizeObserver.observe(container.value)
    }
}

watch(theme, value => {
    if (!map || !mapReady.value) return
    applyBasemapTheme(map, baseStyle(), value)
    map.triggerRepaint()
})

watch(() => props.addressPreview, (next, previous) => {
    syncAddressPreview()
    if ((next || !props.draft.checkingSelection) && next?.groups[0] !== previous?.groups[0]) fitContext()
})

watch(() => props.layerOrder, () => applyLayerOrder(), { deep: true })
function focusMap() {
    container.value?.focus({ preventScroll: true })
}

function showCity(point: AnalysisPoint) {
    map?.jumpTo({ center: [point.lon, point.lat], zoom: 12 })
    focusMap()
}

defineExpose({
    focusMap, showCity, fitPlace, centerPoi, visibleStationIds, visiblePoiIds, restorePendingPoint,
    fitContext, fitStation, keepStationClearOfWind, draftCardPosition, mapReady,
    closeMenus: () => toolbar.value?.closeMenus(),
})

onMounted(initMap)
onBeforeUnmount(() => {
    imageryBasemap.dispose()
    resizeObserver?.disconnect()
    resizeObserver = null
    map?.remove()
    map = null
    mapReady.value = false
})
</script>

<template>
    <MapToolbar ref="toolbar" :basemap-mode="basemapMode" :can-zoom-in="canZoomIn" :can-zoom-out="canZoomOut" @zoom="zoomMap">
        <template #return-area><slot name="return-area" /></template>
        <template #layers>
            <slot name="layers" />
        </template>
        <template #view="{ open }">
            <MapViewSettings v-show="open" :ready="mapReady" :imagery="basemapMode !== 'map'" :terrain="terrainEnabled"
                :theme="theme" @update:theme="setMapTheme"
                @basemap="selectBasemap" @terrain-mode="setTerrainMode">
                <BuildingShadowControls v-if="terrainEnabled && basemapMode === 'map'"
                    v-model:enabled="buildingShadowsEnabled" v-model:date="buildingShadowDate"
                    v-model:time="buildingShadowTime" :daylight="buildingShadowDaylight" :hint="buildingShadowHint" />
                <small v-if="terrainEnabled" class="pa-layer-sub">При приближении видны здания с приблизительными высотами.</small>
            </MapViewSettings>
        </template>
    </MapToolbar>
    <div class="pa-map-host" :class="{ 'is-picking': draft.pickMode }"
        :data-map-theme="theme" :data-layer-order="props.layerOrder.join(' ')">
        <div
            ref="container"
            class="pa-map"
            role="application"
            tabindex="0"
            :aria-label="draft.pickMode ? 'Карта анализа места. Enter выбирает точку в центре, Escape отменяет выбор.' : 'Карта анализа места'"
            @keydown="mapKeydown"
        ></div>
        <MapPoiGroupList v-if="activePoiGroup" ref="poiGroupList" :id="poiGroupListId"
            :items="activePoiGroup.items" :selected-poi="objects.selectedPoi" :covered-bottom="coveredBottom"
            @highlight="(id, origin) => emit('highlight-poi', id, origin)"
            @close="setPoiGroup(null, true)" @select="emit('select-poi', $event)" />
        <Teleport v-if="basemapMode === 'satellite' && imagery && imageryAttributionTarget" :to="imageryAttributionTarget">
            <div class="maplibregl-ctrl pa-imagery-credit" aria-label="Источник спутниковой подложки">
                <img class="pa-imagery-credit__logo" :src="googleMapsLogo" alt="Google Maps">
                <span>{{ imagery.attribution }}</span>
            </div>
        </Teleport>
        <div v-if="$slots.selection || $slots['station-action'] || rasterError || terrainError || basemapError" class="pa-map-notices">
            <slot name="selection" />
            <slot name="station-action" />
            <MapAlert v-if="basemapError" action="Повторить" @action="selectBasemap(true)">
                Спутниковая подложка недоступна. Показана обычная карта.
            </MapAlert>
            <MapAlert v-if="terrainError">Рельеф недоступен. Карта переключена в 2D.</MapAlert>
            <MapAlert v-if="rasterError" action="Повторить" @action="emit('retry-satellite')">
                Не удалось загрузить изображение. Аналитика по кругу сохранена.
            </MapAlert>
        </div>
        <div v-if="mapStatus !== 'ready' && basemapMode !== 'satellite'" class="pa-map-status">
            <span role="status">{{ mapStatusText }}</span>
            <button v-if="mapStatus === 'error'" type="button" class="pa-outline" @click="retryMapLoading">Повторить загрузку карты</button>
        </div>
    </div>
</template>
