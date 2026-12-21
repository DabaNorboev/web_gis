<script setup lang="ts">
import MapViewSettings from '@/components/place-analysis/MapViewSettings.vue'
import BuildingShadowControls from '@/components/place-analysis/BuildingShadowControls.vue'
import { useMapCanvas } from '@/composables/useMapCanvas'
import { useMapPicking, type MapEvents } from '@/composables/useMapPicking'
import { currentShadowDate } from '@/utils/buildingShadows'
import { useBuildingPreferences } from '@/composables/useAnalysisPreferences'
import MapPoiGroupList from './MapPoiGroupList.vue'
import MapToolbar from './MapToolbar.vue'
import { useTemplateRef, ref, watch } from 'vue'
import MapAlert from './MapAlert.vue'
import googleMapsLogo from '@/maps/google-maps-attribution.png'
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
import { vectorBasemapSourceId } from '@/utils/buildingMap'
import { addWindLayers, useMapAir, type AirOverlay } from '@/composables/useMapAir'
import { useMapCamera } from '@/composables/useMapCamera'
import { addPoiLayers, useMapPois, type PoiOverlay } from '@/composables/useMapPois'

const input = withDefaults(defineProps<{
    objects: PoiOverlay
    highlightedStation: string | null
    air: AirOverlay
    satellite: SatelliteOverlay
    addressPreview?: AddressSearchPreview | null
    frame: { center: AnalysisPoint; area: Polygon | null; bounds: [number, number, number, number] | null; radius: number; stale: boolean }
    visibility: { placePin: boolean; radius: boolean; serviceBoundary: boolean }
    viewport: { bottomInset: () => number; coveredBottom: number }
    layerOrder: AnalysisLayer[]
    draft: MapDraft
}>(), { addressPreview: null })
const emit = defineEmits<MapEvents>()

// Keep layer watches on individual fields when the parent replaces a frame.
const props = {
    get center() { return input.frame.center },
    get radius() { return input.frame.radius },
    get analysisArea() { return input.frame.area },
    get analysisBounds() { return input.frame.bounds },
    get geometryStale() { return input.frame.stale },
    get showPlacePin() { return input.visibility.placePin },
    get showRadius() { return input.visibility.radius },
    get showServiceBoundary() { return input.visibility.serviceBoundary },
    get bottomInset() { return input.viewport.bottomInset },
    get coveredBottom() { return input.viewport.coveredBottom },
    get objects() { return input.objects },
    get air() { return input.air },
    get satellite() { return input.satellite },
    get layerOrder() { return input.layerOrder },
    get highlightedStation() { return input.highlightedStation },
    get addressPreview() { return input.addressPreview },
    get draft() { return input.draft },
}
const toolbar = useTemplateRef<InstanceType<typeof MapToolbar>>('toolbar')
const { buildingShadowsEnabled } = useBuildingPreferences()
const buildingShadowDate = ref(currentShadowDate())
const buildingShadowTime = ref('12:00')

const container = ref<HTMLElement | null>(null)
const serviceBoundaryUrl = new URL('../../../gis/krasnoyarsk-boundary.geojson', import.meta.url).href

const { theme, setMapTheme, basemapMode, imagery, basemapError, selectBasemap, imageryAttributionTarget,
    mapStatus, mapStatusText, retryMapLoading, mapReady, readyMap, getMap, focusMap, showCity } =
    useMapCanvas(container, {
        center: () => props.center,
        bind(map) {
            syncZoom()
            map.on('zoom', syncZoom)
            map.on('move', positionDraftCard)
            map.on('moveend', spaceAddressMarkers)
            map.on('moveend', syncVisibleMarkers)
            map.on('moveend', scheduleBuildingShadows)
            map.on('zoom', syncBuildingsVisibility)
            map.on('click', mapClick)
        },
        ready(map) {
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
        },
        source(event) {
            if (event.sourceId === vectorBasemapSourceId && buildingShadowsEnabled.value) scheduleBuildingShadows()
            onTerrainSourceData(event)
        },
        rasterError: sourceId => onRasterError(sourceId),
        resize() {
            positionDraftCard()
            if (props.objects.showObjects && props.objects.selectedPoi
                && !props.draft.draftMode && !props.draft.moveMode && !props.addressPreview) {
                centerPoi(props.objects.selectedPoi)
            } else fitContext()
            syncVisibleMarkers()
        },
    })
const { mapKeydown, mapClick } = useMapPicking(getMap, props, emit)
const { visibleStationIds, syncVisibleStations, selectedStationElement, syncStationMarkers, syncWind, orderStations } =
    useMapAir(readyMap, props, {
        select: id => emit('select-marker', 'station', id), openWind: () => emit('open-wind'),
        highlight: (id, source) => emit('highlight-marker', 'station', id, source),
    })
const { visiblePoiIds, activePoiGroup, poiGroupListId, setPoiGroup, poiPosition,
    syncVisiblePois, syncPoiGeometry, syncPoiMarkers, orderPois } = useMapPois(readyMap, props, {
    select: id => emit('select-marker', 'poi', id),
    highlight: (id, source) => emit('highlight-marker', 'poi', id, source),
    focusMap,
})
const { fitContext, fitStation, fitPlace, keepStationClearOfWind, draftCardPosition, positionDraftCard,
    centerPoi, syncZoom, zoomMap, canZoomIn, canZoomOut } =
    useMapCamera(getMap, readyMap, container, props, { selectedStationElement, poiPosition })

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
const { addBoundary, addRadii } = useMapAreas(readyMap, props)
const { restorePendingPoint } = useMapPlaceMarkers(readyMap, props, point => emit('drag-point', point))
const { rasterError, syncSatelliteRasters, addSatelliteClips, onRasterError } = useMapSatellite(readyMap, props, applyLayerOrder)

function applyLayerOrder() {
    const map = readyMap()
    if (!map) return
    orderAnalysisLayers(map, props.layerOrder)
    orderPois()
    orderStations()
    map.triggerRepaint()
}

const { syncAddressPreview, spaceAddressMarkers } = useMapAddressPreview(
    readyMap,
    () => props.addressPreview,
    (id, source) => emit('highlight-marker', 'address', id, source),
    id => emit('select-marker', 'address', id),
)

watch(() => props.addressPreview, (next, previous) => {
    syncAddressPreview()
    if ((next || !props.draft.checkingSelection) && next?.groups[0] !== previous?.groups[0]) fitContext()
})

watch(() => props.layerOrder, () => applyLayerOrder(), { deep: true })

defineExpose({
    focusMap, showCity, visibleStationIds, visiblePoiIds, restorePendingPoint,
    camera: { fitContext, fitStation, fitPlace, keepStationClearOfWind, centerPoi },
    draftCardPosition, mapReady, closeMenus: () => toolbar.value?.closeMenus(),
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
            :items="activePoiGroup.items" :selected-poi="objects.selectedPoi" :covered-bottom="viewport.coveredBottom"
            @highlight="(id, origin) => emit('highlight-marker', 'poi', id, origin)"
            @close="setPoiGroup(null, true)" @select="emit('select-marker', 'poi', $event)" />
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
