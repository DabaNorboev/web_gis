<script setup lang="ts">
import { panelOptions } from '@/components/place-analysis/asyncPanel'
import PointConfirmationCard from '@/components/place-analysis/PointConfirmationCard.vue'
import { computed, defineAsyncComponent, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import {
    ChevronDown, ChevronUp,
    Wind, PanelLeftClose, PanelLeftOpen, LocateFixed,
} from '@lucide/vue'
import { useSiteTheme } from '@/composables/useSiteTheme'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import MapAlert from '@/components/place-analysis/MapAlert.vue'
import AnalysisTabs from '@/components/place-analysis/AnalysisTabs.vue'
import AnalysisStart from '@/components/place-analysis/AnalysisStart.vue'
import AnalysisPreferences from '@/components/place-analysis/AnalysisPreferences.vue'
import PlaceAnalysisMap from '@/components/place-analysis/PlaceAnalysisMap.vue'
import { type AnalysisLayer, type AnalysisTab, type SatelliteMode } from '@/place-analysis'
import AnalysisProgress from '@/components/place-analysis/AnalysisProgress.vue'
import AnalysisHeader from '@/components/place-analysis/AnalysisHeader.vue'
import PointAddressReference from '@/components/place-analysis/PointAddressReference.vue'
import { useAnalysisSearch } from '@/composables/useAnalysisSearch'
import { useMapPointSelection } from '@/composables/useMapPointSelection'
import { usePrimarySelection } from '@/composables/usePrimarySelection'
import { ndviBands } from '@/utils/satellite'
import PlaceNdviLegend from '@/components/place-analysis/PlaceNdviLegend.vue'
import { useAnalysisAirHistory } from '@/composables/useAnalysisAirHistory'
import { useWindOverlay } from '@/composables/useWindOverlay'
import { useMapControls, useTabLayers } from '@/composables/useMapControls'
import { useMarkerHighlight } from '@/composables/useMarkerHighlight'
import { useAnalysisPois } from '@/composables/useAnalysisPois'
import { useAirChartDock } from '@/composables/useAirChartDock'
import { useAirDockHeight } from '@/composables/useAirDockHeight'
import { useAnalysisPreferences } from '@/composables/useAnalysisPreferences'
import { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import { useAnalysisHeader } from '@/composables/useAnalysisHeader'
import { useSidebarWidth } from '@/composables/useSidebarWidth'
import { useSheetLayout } from '@/composables/useSheetLayout'
import { useAnalysisSheet } from '@/composables/useAnalysisSheet'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'
import { useSatelliteDisplay } from '@/composables/useSatelliteDisplay'
import { useObjectOverlay, useAirOverlay } from '@/composables/useMarkerOverlays'
import '../../css/place-analysis.css'

const AirStationList = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/AirStationList.vue') })
const MapLayersPanel = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/MapLayersPanel.vue') })
const PlaceAnalysisWind = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisWind.vue') })
const PlaceAnalysisGuide = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisGuide.vue') })
const PlaceAnalysisAir = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisAir.vue') })
const SatelliteControls = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/SatelliteControls.vue') })
const PlaceAnalysisResults = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisResults.vue') })

const { vegetationEnabled } = useAnalysisPreferences()
const analysis = usePlaceAnalysis({ satelliteEnabled: vegetationEnabled.value })
const { cancelledBlocks } = analysis
const sheet = useAnalysisSheet()
const { mobile, position: sheetPosition, dragHeight: sheetDragHeight } = sheet
const primary = usePrimarySelection(analysis, vegetationEnabled, {
    resolveAddress: address => acceptLocalAddress(address),
    clearAddress: () => search.clearAddress(),
    started: showAnalysis,
})
const {
    place, hasSelection, requests, replacingSelection, hasFreePoint, analysisPlaceLabel,
    referencePoint, pointReference, showPointReference,
    acceptLocalAddress, acceptGeocodingSelection, commitRadius,
} = primary
const {
    checkingSelection, showSelectionProgress, selectionIssue,
    pickMode, moveMode, pendingPoint, drafting,
} = primary.draft
const { candidates: pointCandidates, status: pointStatus, transitionPending, transitionError } = pointReference
const {
    stationRadius, pinnedStations, changeStations, radius, nextRadius, appliedRadius, realDate, satelliteNeedsRadius, airData, analysisLoading,
    geocodingAuthorizationExpired, selectionError, authorizationBlocked,
    retireGeocodingSelection, loadBlock, resumeAnalysis, chooseSatelliteDate,
} = requests
const {
    displayedGeometry, geometryStale, satelliteCatalog, satelliteStaleRadius, satelliteData,
    satelliteLayers,
} = requests.mapData
const search = useAnalysisSearch(primary.draft, () => mapRef.value?.restorePendingPoint())
const {
    searchMode, localSearchRef, geocodingPreview,
} = search
const realPoi = computed(() => analysis.blocks.poi.response?.blocks.poi)
function showAnalysis() {
    radiusOpen.value = false
    if (placeMenuOpen.value) void nextTick(focusPlaceControl)
    placeMenuOpen.value = false
    stationContext.value = null
    sheet.open()
    void nextTick(() => mapRef.value?.fitContext())
}
const activeTab = ref<AnalysisTab>('overview')
const { manual, showObjects, showStations, showSatellite } = useTabLayers(activeTab)
const firstCenter = computed(() => displayedGeometry.value?.place.point ?? place.value)
const mapFrame = computed(() => ({
    center: firstCenter.value,
    area: displayedGeometry.value?.analysis_area ?? null,
    bounds: displayedGeometry.value?.analysis_bounds ?? null,
    radius: displayedGeometry.value?.radius_m ?? appliedRadius.value,
    stale: geometryStale.value || replacingSelection.value,
}))
const {
    satelliteOverlay: normalSatelliteOverlay, satelliteAvailable, satelliteLabel, previewAvailable, activeSatelliteLegend,
    ndviLegendVisible, satelliteMode, satelliteOpacity, togglePreview, resetSatelliteDisplay,
} = useSatelliteDisplay(requests.mapData, activeTab, replacingSelection, vegetationEnabled, showSatellite)
const selectedBands = ref<number[]>([])
const currentObservation = computed(() => satelliteNeedsRadius.value || satelliteStaleRadius.value !== null
    ? undefined : satelliteData.value?.selected)
const satelliteOverlay = computed(() => {
    const base = normalSatelliteOverlay.value
    const bands = activeSatelliteLegend.value && selectedBands.value.length
        && activeTab.value === 'satellite' && base.mode === 'ndvi' ? ndviBands(activeSatelliteLegend.value) : []
    const ndviColors = selectedBands.value.length === bands.length ? '' : selectedBands.value
        .flatMap(index => bands[index]?.colors ?? []).map(color => color.slice(1).toLowerCase()).join('-')
    return { ...base, ndviColors }
})
const draftAnalysisRadius = nextRadius
const pois = useAnalysisPois(realPoi, activeTab, showObjects)
const {
    activeCategory, failedPoiCategories, shownPoiCategories, selectedPoiId, highlightedPoi,
    observations, listedPois, hiddenMapCategories, mapPois, selectCategory, highlightPoi,
} = pois
const history = useAnalysisAirHistory(airData, () => analysis.blocks.air.phase === 'loading', () => loadBlock('air'))
const {
    selectedStationId, stationContext, nearestMappedStation, mapStations, historyStation, historyState, loadHistory,
    pickedHour, chartOnly, explicitHour, defaultHour, selectedHour, hourState, loadHour, hourRows, airRange, dailyAirState, loadDailyAir,
} = history
const {
    objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible,
    toggleMapCategory, setMapCategories,
} = useObjectOverlay(pois, activeTab)
const { desktopChartDocked, chartTarget, toggleChartDock } = useAirChartDock(mobile, () => {
    sidebarCollapsed.value = false
    selectTab('air')
})
const workspace = ref<HTMLElement | null>(null)
const mapWorkspace = useTemplateRef<HTMLElement>('mapWorkspace')
const airDock = useAirDockHeight(mapWorkspace)
const { height: airDockHeight, min: airDockMin, max: airDockMax, dragging: airDockDragging } = airDock
const sidebar = useSidebarWidth(workspace, 'analysis')
const { enabled: sidebarResizable, width: sidebarWidth, bounds: sidebarBounds, style: sidebarStyle, dragging: sidebarDragging } = sidebar
const showWind = ref(false)
const windEnabled = computed(() => showWind.value && activeTab.value === 'air')
const windMapVisible = computed(() => windEnabled.value && !drafting.value && !geocodingPreview.value)
const wind = useWindOverlay(windEnabled, windMapVisible, firstCenter, () => {
    const station = historyStation.value
    return showStations.value && hasSelection.value && station?.crs === 'EPSG:4326' ? station : null
}, () => mapRef.value?.keepStationClearOfWind())

const {
    windStationLine, windArrow, mobileWindLabel, roseOpen, stationSide,
    currentWind, retryCurrentWind, windRose, retryWindRose,
} = wind
const { highlighted: highlightedStation, highlight: highlightStation } = useMarkerHighlight([activeTab, mapStations, showStations, selectedStationId])
const airOverlay = useAirOverlay(history, wind, showStations)

function focusWindSummary() {
    if (mobile.value) sheetPosition.value = 'full'
    void nextTick(() => document.getElementById('pa-wind-summary')?.focus())
}
const stationToShow = computed(() => {
    const view = mapRef.value
    if (!showStations.value || !view?.mapReady || drafting.value || geocodingPreview.value) return null
    const selected = historyStation.value
    if (selected?.crs === 'EPSG:4326' && (stationContext.value || activeTab.value === 'air')
        && !view.visibleStationIds.includes(selected.id)) {
        return { point: selected, selected: true, label: 'Показать станцию' }
    }
    const nearest = nearestMappedStation.value
    if (activeTab.value === 'air' && displayedGeometry.value && !view.visibleStationIds.length && nearest?.crs === 'EPSG:4326') {
        return { point: nearest, selected: false, label: 'Показать ближайшую станцию' }
    }
    return null
})
const { siteTheme } = useSiteTheme()
const resultsPanel = useTemplateRef<HTMLElement>('resultsPanel')
const mapRef = useTemplateRef<InstanceType<typeof PlaceAnalysisMap>>('mapRef')
watch([mobile, sheetPosition], () => {
}, { flush: 'post' })
const sheetHidden = computed(() => mobile.value && drafting.value)
const {
    sidebarCollapsed, sidebarHidden, sidebarAction, skipToResults, showMapAndFocus, openResults,
    sheetClosed, sheetLabels, sheetAction, sheetInset,
    mapBottomInset, collapseSheet, revealMobileMap,
} = useSheetLayout(sheet, sheetHidden, hasSelection, () => mapRef.value?.focusMap())

watch(realDate, () => {
    satelliteMode.value = 'snapshot'
    selectedBands.value = []
}, { flush: 'sync' })

function changeSatelliteMode(mode: SatelliteMode) {
    if (!satelliteLayers.value?.[mode === 'ndvi' ? 'ndvi' : 'true-color']) return
    if (satelliteMode.value === mode) return
    satelliteMode.value = mode
    if (showSatellite.value && previewAvailable.value) revealMobileMap()
}

function toggleSatellitePreview() {
    if (!togglePreview() || !mobile.value) return
    showMapAndFocus()
    void nextTick(() => mapRef.value?.fitContext())
}
const header = useAnalysisHeader(
    () => mobile.value && !sheetClosed.value && !sheetHidden.value,
    () => transitionPending.value,
)
const {
    placeMenuOpen, focusPlaceControl, togglePlaceMenu,
    preferencesOpen, radiusOpen, closeHeaderPopovers,
} = header


function activatePlaceControl() {
    if (pickMode.value || moveMode.value) cancelPoint()
    else if (hasSelection.value) togglePlaceMenu()
    else enterPointMode('pick')
}
const {
    showRadius, showServiceBoundary, layerOrder, availableLayerOrder, moveLayer,
} = useMapControls(() => ({
    objects: availableMapCategories.value.length > 0,
    stations: airOverlay.value.stations.length > 0,
    radius: !!displayedGeometry.value?.analysis_area,
    satellite: satelliteAvailable.value,
}))

const checkedLayers = computed<Record<AnalysisLayer, boolean>>(() => ({
    objects: allMapCategoriesVisible.value,
    stations: showStations.value,
    satellite: showSatellite.value,
    radius: showRadius.value,
}))
function changeMapLayer(key: AnalysisLayer, visible: boolean | null) {
    if (visible === null) {
        if (key === 'objects') setMapCategories(true)
        delete manual[key]
        return
    }
    if (key === 'objects') setMapCategories(visible)
    else if (key === 'stations') showStations.value = visible
    else if (key === 'radius') showRadius.value = visible
    else {
        showSatellite.value = visible
        if (visible && satelliteLayers.value) revealMobileMap()
    }
}
watch(place, (current, previous) => {
    if (current.id === null && previous.id !== null) search.searchQuery.value = ''
    requests.resetPlace()
    selectedBands.value = []
    selectedStationId.value = null
    resetSatelliteDisplay()
    stationContext.value = null
    pickedHour.value = null
}, { flush: 'sync' })
function selectTab(tab: AnalysisTab) {
    if (!hasSelection.value) return
    activeTab.value = tab
}

function openAnalysisTab(key: AnalysisBlockKey) {
    const tab = key === 'poi' ? 'objects' : key
    selectTab(tab)
    void nextTick(() => document.getElementById(`pa-tab-${tab}`)?.focus())
}

function scrollToPoi(id: string) {
    void nextTick(() => {
        const row = Array.from(resultsPanel.value?.querySelectorAll<HTMLElement>('[data-poi-id]') ?? [])
            .find(element => element.dataset.poiId === id)
        row?.scrollIntoView({ block: 'nearest' })
        row?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
    })
}

function selectPoi(id: string) {
    stationContext.value = null
    selectedPoiId.value = id
    if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
    void nextTick(() => mapRef.value?.centerPoi(id))
}

function selectPoiFromMap(id: string) {
    const poi = mapPois.value.find(item => item.id === id)
    if (!poi) return
    openResults()
    selectTab('objects')
    if (activeCategory.value !== 'all') activeCategory.value = poi.category
    selectPoi(id)
    scrollToPoi(id)
}

const { mapDraft, enterPointMode, onMapPoint, onPointDrag, returnToCity, confirmPoint, cancelPoint } =
    useMapPointSelection(primary, {
        mapRef, sheet, search, draftAnalysisRadius, focusPlaceControl,
        closeMenus(entering) {
            placeMenuOpen.value = false
            mapRef.value?.closeMenus()
            if (entering) {
                search.dismissModeMenu()
                radiusOpen.value = false
            }
        },
    })

function applyStationRadius(event: Event) {
    const field = event.target as HTMLInputElement
    if (field.valueAsNumber !== stationRadius.value) changeStations(field.valueAsNumber, pinnedStations.value)
    field.value = String(stationRadius.value)
}

function selectStation(id: string) {
    const station = airData.value?.stations.find(item => item.id === id)
    if (!station) return
    if (station.crs === 'EPSG:4326') {
        search.clearSearchDraft()
    }
    selectedPoiId.value = null
    selectedStationId.value = id
    stationContext.value = station.crs === 'EPSG:4326' ? { lon: station.lon, lat: station.lat } : null
    void nextTick(() => document.getElementById('pa-air-station')?.focus())
}

function selectStationFromMap(id: string) {
    openResults()
    selectTab('air')
    selectStation(id)
}

const canReturnToArea = computed(() => !drafting.value && !geocodingPreview.value
    && mapRef.value?.mapReady && mapFrame.value.bounds && (stationContext.value || selectedPoiId.value))

function returnToArea() {
    selectedPoiId.value = null
    stationContext.value = null
    if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
    void nextTick(() => {
        mapRef.value?.fitPlace()
        mapRef.value?.focusMap()
    })
}

function showStationOnMap() {
    const target = stationToShow.value
    if (!target) return
    if (mobile.value) sheetPosition.value = 'collapsed'
    if (target.selected && !stationContext.value) stationContext.value = { lon: target.point.lon, lat: target.point.lat }
    else void nextTick(() => mapRef.value?.fitStation(target.point))
    void nextTick(() => mapRef.value?.focusMap())
}

onMounted(() => {
    document.title = 'Анализ места — PlaceLens'
})
</script>

<template>
    <div class="pa-page" @pointerdown="closeHeaderPopovers">
        <a class="pa-skip" href="#pa-panel" @click="skipToResults">К содержанию анализа</a>
        <AnalysisHeader :header="header" :search="search" :search-in-panel="!mobile && !sidebarHidden" :draft="mapDraft"
            :selection="{ label: analysisPlaceLabel, selected: hasSelection, free: hasFreePoint, replacing: replacingSelection }"
            :reference-point="referencePoint" :selection-error="selectionError"
            v-model:radius="radius" :next-radius="nextRadius" @commit="commitRadius"
            @activate="activatePlaceControl" @pick="enterPointMode" @point="onMapPoint"
            @local="acceptLocalAddress" @geocoded="acceptGeocodingSelection"
            @retire="retireGeocodingSelection" @authorization-expired="geocodingAuthorizationExpired = $event">
            <template #reference>
                <PointAddressReference v-if="showPointReference" :candidates="pointCandidates" :status="pointStatus"
                    :transition-pending="transitionPending" :transition-error="transitionError"
                    @analyze="pointReference.analyzeAddress" @retry="pointReference.retry" />
            </template>
            <AnalysisPreferences v-model:open="preferencesOpen" v-model:theme="siteTheme" />
        </AnalysisHeader>

        <div ref="workspace" class="pa-body" :class="{ 'is-resizing': sidebarDragging, 'is-panel-collapsed': sidebarHidden }"
            :style="[sidebarStyle, { '--pa-map-inset': `${sheetInset}px` }]">
            <aside v-show="!sidebarHidden" id="pa-panel" ref="sheetPanel" class="pa-panel" aria-label="Панель анализа места" tabindex="-1"
                :data-position="sheetPosition" :class="{ 'is-picking': sheetHidden, 'is-dragging': sheetDragHeight !== null }" :inert="sheetHidden"
                :style="sheetDragHeight === null ? undefined : { '--pa-sheet-drag': `${sheetDragHeight}px` }"
                @keydown.esc="collapseSheet">
                <!-- The pointer handler can move the sheet before the browser synthesizes a click. -->
                <button ref="sheetHandle" class="pa-sheet-handle" type="button"
                    :aria-label="`${sheetAction}. Панель ${sheetLabels[sheetPosition]}`"
                    :aria-expanded="!sheetClosed" aria-controls="pa-sheet-content"
                    @pointerdown="sheet.pointerDown" @pointermove="sheet.pointerMove" @pointerup="sheet.pointerEnd" @pointercancel="sheet.pointerEnd"
                    @lostpointercapture="sheet.pointerEnd" @touchend.prevent
                    @click="$event.detail === 0 && sheet.cycle()" @keydown="sheet.keydown">
                    <span class="pa-sheet-handle__grip" aria-hidden="true" />
                    <span>
                        {{ sheetAction }}
                        <small v-if="sheetClosed && !hasSelection">Найдите адрес или коснитесь карты</small>
                    </span>
                    <component :is="sheetPosition === 'full' ? ChevronDown : ChevronUp" :size="15" aria-hidden="true" />
                </button>
                <div id="pa-sheet-content" class="pa-panel__content" :inert="sheetClosed">
                    <div id="pa-panel-search"></div>
                    <AnalysisTabs v-if="hasSelection" :active-tab="activeTab"
                        :blocks="analysis.blocks" :partial-poi="failedPoiCategories.length > 0" @select="selectTab" />

                    <AnalysisStart v-if="!hasSelection" :drafting="pickMode || !!pendingPoint"
                        @search="search.focusAddressSearch" @point="activatePlaceControl" />
                    <div v-else class="pa-panel__details">
                        <AnalysisProgress :replacing-selection="replacingSelection" :geometry-stale="geometryStale"
                            :map-radius="mapFrame.radius" :loading="analysisLoading" :cancelled="!!cancelledBlocks.length"
                            :can-resume="!authorizationBlocked && !!analysis.input.value"
                            @cancel="analysis.cancelLoading()" @resume="resumeAnalysis" />

                        <div ref="resultsPanel" :id="`pa-panel-${activeTab}`" class="pa-panel__scroll" role="tabpanel" :aria-labelledby="`pa-tab-${activeTab}`">
                            <div v-if="mobile" class="pa-sheet-place-actions">
                                <h1 class="pa-sheet-place" :aria-label="analysisPlaceLabel">
                                    <button ref="sheetPlaceButton" class="pa-outline" type="button" :aria-expanded="placeMenuOpen"
                                        :aria-label="`Действия для места: ${analysisPlaceLabel}`" aria-controls="pa-place-menu" @click="togglePlaceMenu(true)">
                                        <span>{{ analysisPlaceLabel }}</span><ChevronDown :size="15" aria-hidden="true" />
                                    </button>
                                </h1>
                            </div>
                            <PlaceAnalysisWind v-if="mobile && windEnabled" class="pa-wind--sheet"
                                :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="stationSide"
                                @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                            <div v-if="!mobile" class="pa-result-heading">
                                <h1>{{ analysisPlaceLabel }}</h1>
                            </div>
                            <PlaceAnalysisGuide v-if="activeTab !== 'overview'" :key="activeTab" :topic="activeTab" :coverage="currentObservation?.coverage" />
                            <PlaceAnalysisResults :tab="activeTab" :blocks="analysis.blocks" :cancelled-blocks="cancelledBlocks"
                                :failed-categories="failedPoiCategories"
                                :category="activeCategory" :enabled-categories="shownPoiCategories"
                                :poi-list="{ items: listedPois, observations, selectedPoi: selectedPoiId, highlightedPoi, mappedPois: mapPois,
                                    inViewPoiIds: mapRef?.mapReady ? mapRef.visiblePoiIds : null }"
                                :applied-radius="appliedRadius" :can-load="!!analysis.input.value"
                                :satellite-stale-radius="satelliteStaleRadius"
                                :satellite-needs-radius="satelliteNeedsRadius" :can-load-satellite="!geocodingAuthorizationExpired" :satellite-catalog="satelliteCatalog"
                                @load="loadBlock" @open="openAnalysisTab" @poi="selectPoi" @highlight-poi="highlightPoi" @category="selectCategory">
                                <template #station-search>
                                    <label class="pa-air-heading">Радиус поиска станций, м
                                        <input class="pa-outline" type="number" min="1000" max="20000" step="1"
                                            :defaultValue="stationRadius" :disabled="authorizationBlocked || analysis.blocks.air.phase === 'stale'"
                                            @change="applyStationRadius">
                                    </label>
                                    <p v-if="airData?.missing_selected_ids.length" class="pa-note">Часть выбранных станций отсутствует в выпуске.</p>
                                    <button v-if="pinnedStations.length" type="button" class="pa-outline" @click="changeStations(stationRadius, [])">
                                        Снять выбор станций ({{ pinnedStations.length }})
                                    </button>
                                </template>
                                <template #air-history="{ stations, nearestStation, expanded, setExpanded }">
                                    <AirStationList :stations="stations" :nearest-station="nearestStation"
                                        :expanded="expanded" @update:expanded="setExpanded"
                                        :highlighted-station="highlightedStation" @highlight="highlightStation"
                                        :selected-station="selectedStationId" :air-hour-rows="hourRows" :air-hour="selectedHour"
                                        :chart-only="chartOnly" :explicit-hour="explicitHour" :default-air-hour="defaultHour" :hour-phase="hourState.phase"
                                        @pin="id => changeStations(stationRadius, pinnedStations.includes(id)
                                            ? pinnedStations.filter(value => value !== id) : [...pinnedStations, id])"
                                        @station="selectStation" @clear-air-hour="pickedHour = null" @retry-hour="loadHour" />
                                    <p v-if="expanded && historyStation && !desktopChartDocked" class="pa-note" data-history-station>
                                        График станции «{{ historyStation.name }}»
                                    </p>
                                    <div ref="inlineAirHistory"></div>
                                </template>
                                <template #satellite-controls="{ catalog, disabled }">
                                    <SatelliteControls :catalog="catalog" :disabled="disabled" v-model:opacity="satelliteOpacity"
                                        :date="realDate" :satellite-mode="satelliteMode" :ndvi-available="!!satelliteLayers?.ndvi" :preview-available="previewAvailable"
                                        :preview-visible="showSatellite && satelliteOpacity > 0" @preview="toggleSatellitePreview"
                                        @date="chooseSatelliteDate" @satellite-mode="changeSatelliteMode" />
                                </template>
                                <template #satellite-legend>
                                    <section v-if="ndviLegendVisible && activeSatelliteLegend" class="pa-legend" aria-label="Цвета NDVI на карте">
                                        <h3 class="pa-legend__title">Цвета NDVI на карте</h3>
                                        <PlaceNdviLegend v-model:bands="selectedBands" :observation="currentObservation" :legend="activeSatelliteLegend" class="pa-ndvi-legend--compact" />
                                    </section>
                                </template>
                            </PlaceAnalysisResults>
                        </div>
                    </div>
                </div>
            </aside>

            <div v-if="sidebarResizable && !sidebarHidden" class="pa-divider" role="separator" tabindex="0"
                aria-label="Ширина панели анализа" aria-orientation="vertical" aria-controls="pa-panel"
                :aria-valuemin="sidebarBounds.min" :aria-valuemax="sidebarBounds.max" :aria-valuenow="sidebarWidth"
                :aria-valuetext="`${sidebarWidth} пикселей`"
                @pointerdown="sidebar.pointerDown" @pointermove="sidebar.pointerMove" @pointerup="sidebar.pointerEnd"
                @pointercancel="sidebar.pointerEnd" @lostpointercapture="sidebar.pointerEnd" @keydown="sidebar.keydown"></div>

            <div ref="mapWorkspace" class="pa-map-workspace" :class="{ 'is-resizing-dock': airDockDragging }">
            <section class="pa-map-shell" aria-label="Карта анализа">
                <button v-if="!mobile" type="button" class="pa-map-menu-toggle pa-sidebar-toggle"
                    :aria-label="sidebarAction" :title="sidebarAction" :aria-expanded="!sidebarHidden" aria-controls="pa-panel"
                    @click="sidebarCollapsed = !sidebarCollapsed">
                    <component :is="sidebarHidden ? PanelLeftOpen : PanelLeftClose" :size="18" aria-hidden="true" />
                </button>
                <PlaceAnalysisMap
                    ref="mapRef"
                    :objects="objectOverlay" :air="airOverlay" :satellite="satelliteOverlay"
                    :has-selection="hasSelection"
                    :center="mapFrame.center"
                    :bottom-inset="mapBottomInset"
                    :covered-bottom="sheetInset"
                    :analysis-area="mapFrame.area"
                    :show-place-pin="hasSelection && !moveMode"
                    :geometry-stale="mapFrame.stale"
                    :analysis-bounds="mapFrame.bounds"
                    :radius="mapFrame.radius"
                    :show-radius="showRadius"
                    :show-service-boundary="showServiceBoundary"
                    :layer-order="layerOrder"
                    :address-preview="pickMode || moveMode || searchMode !== 'local' ? null : localSearchRef?.preview"
                    @open-wind="focusWindSummary"
                    :draft="mapDraft"
                    @select-point="onMapPoint"
                    @drag-point="onPointDrag"
                    @highlight-address="(id, source) => localSearchRef?.highlightFromMap(id, source)"
                    @select-address="localSearchRef?.choose($event)"
                    @cancel-pick="cancelPoint"
                    @select-poi="selectPoiFromMap"
                    @highlight-poi="(id, source) => highlightPoi(id, source)"
                    :highlighted-station="highlightedStation" @highlight-station="highlightStation"
                    @select-station="selectStationFromMap"
                    @retry-satellite="loadBlock('satellite')"
                >
                    <template #layers>
                        <MapLayersPanel :order="availableLayerOrder" :checked="checkedLayers" :manual="manual"
                            :radius="mapFrame.radius"
                            :categories="{ available: availableMapCategories, hidden: hiddenMapCategories, partial: someMapCategoriesVisible && !allMapCategoriesVisible }"
                            :satellite="{ label: satelliteLabel, needsRadius: satelliteNeedsRadius,
                                legendVisible: ndviLegendVisible, legend: activeSatelliteLegend }"
                            :air="{ active: activeTab === 'air', mapped: !!mapStations.length, hasStations: !!airData?.stations.length,
                                arrow: !!windArrow, line: !!windStationLine, area: !!displayedGeometry?.analysis_area }"
                            v-model:opacity="satelliteOpacity"
                            v-model:show-wind="showWind" v-model:show-service-boundary="showServiceBoundary"
                            @toggle="changeMapLayer" @move="moveLayer" @category="toggleMapCategory" />
                    </template>
                    <template v-if="pickMode || showSelectionProgress || selectionIssue" #selection>
                        <div v-if="pickMode || showSelectionProgress" class="pa-pick-hint" @keydown.esc.stop="cancelPoint">
                            <span role="status">{{ showSelectionProgress ? 'Проверяем, входит ли место в зону анализа…' : 'Укажите точку на карте' }}</span>
                            <button v-if="pickMode" class="pa-outline" type="button" @click="cancelPoint">Отмена</button>
                        </div>
                        <MapAlert v-if="selectionIssue === 'outside'" action="Вернуться к Красноярску" @action="returnToCity">
                            Точку для анализа можно выбрать только в пределах Красноярска.
                        </MapAlert>
                        <MapAlert v-else-if="selectionIssue === 'timeout'">Сервер не ответил вовремя. Выберите это место ещё раз.</MapAlert>
                        <MapAlert v-else-if="selectionIssue">Не удалось проверить границу Красноярска. Выберите это место ещё раз.</MapAlert>
                    </template>
                    <template #return-area>
                        <UiIconButton v-if="canReturnToArea" :icon="LocateFixed" :size="17"
                            label="К области анализа" title="К области анализа" @click="returnToArea" />
                    </template>
                    <template v-if="stationToShow" #station-action>
                        <button v-if="stationToShow" class="pa-outline" type="button" @click="showStationOnMap">{{ stationToShow.label }}</button>
                    </template>
                </PlaceAnalysisMap>

                <PlaceAnalysisWind v-if="!mobile && windMapVisible" ref="mapWindCard" class="pa-wind--map"
                    :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="stationSide"
                    @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                <button v-if="mobile && windMapVisible && (sheetClosed || sheetPosition === 'half')"
                    type="button" class="pa-outline pa-wind-mobile" aria-controls="pa-wind-summary" @click="focusWindSummary">
                    <Wind :size="16" aria-hidden="true" /> {{ mobileWindLabel }}
                </button>

                <div v-if="moveMode" ref="moveHint" class="pa-move-hint" @keydown.esc.stop="cancelPoint">
                    <p role="status">Перетащите текущий маркер или нажмите Enter, чтобы выбрать центр карты. Анализ начнётся после проверки нового положения.</p>
                    <button class="pa-outline" type="button" @click="cancelPoint">Отмена</button>
                </div>
                <PointConfirmationCard v-if="pendingPoint" ref="pointCard" :style="mapRef?.draftCardPosition"
                    :pending-point="pendingPoint" :draft-analysis-radius="draftAnalysisRadius" :checking-selection="checkingSelection"
                    :point-reference="pointReference"
                    @cancel="cancelPoint" @confirm="confirmPoint" />

                <div id="pa-search-attribution"></div>
            </section>
                <div v-show="desktopChartDocked && historyStation" class="pa-air-dock-panel"
                    :style="{ '--air-dock-height': `${airDockHeight}px` }">
                    <div class="pa-air-dock-divider" role="separator" tabindex="0"
                        aria-label="Высота панели графика" aria-orientation="horizontal" aria-controls="pa-air-dock"
                        :aria-valuemin="airDockMin" :aria-valuemax="airDockMax" :aria-valuenow="airDockHeight"
                        :aria-valuetext="`${airDockHeight} пикселей`"
                        @pointerdown="airDock.pointerDown" @pointermove="airDock.pointerMove" @pointerup="airDock.pointerEnd"
                        @pointercancel="airDock.pointerEnd" @lostpointercapture="airDock.pointerEnd" @keydown="airDock.keydown"></div>
                    <div id="pa-air-dock" ref="airDockContent" class="pa-air-dock"></div>
                </div>
            </div>
        </div>
        <Teleport v-if="historyStation && chartTarget" :to="chartTarget">
            <PlaceAnalysisAir v-model:range="airRange" :station="historyStation" :state="historyState" :daily-state="dailyAirState"
                :docked="desktopChartDocked" :mobile="mobile"
                :selected-hour="selectedHour" @hour="pickedHour = $event"
                @retry="loadHistory" @retry-daily="loadDailyAir" @toggle-dock="toggleChartDock" />
        </Teleport>
    </div>
</template>
