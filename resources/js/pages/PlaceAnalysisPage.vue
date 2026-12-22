<script setup lang="ts">
import type { DiningPlace } from '@/types/placeAnalysis'
import { panelOptions } from '@/components/place-analysis/asyncPanel'
import PointConfirmationCard from '@/components/place-analysis/PointConfirmationCard.vue'
import { computed, defineAsyncComponent, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'
import {
    ArrowLeftRight, ChevronDown, ChevronUp,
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
import LocalAddressSearch from '@/components/place-analysis/LocalAddressSearch.vue'
import PointAddressReference from '@/components/place-analysis/PointAddressReference.vue'
import { useAnalysisSearch } from '@/composables/useAnalysisSearch'
import { useMapPointSelection } from '@/composables/useMapPointSelection'
import { usePrimarySelection } from '@/composables/usePrimarySelection'
import { ndviBands } from '@/utils/satellite'
import { useAnalysisAirHistory } from '@/composables/useAnalysisAirHistory'
import { useWindOverlay } from '@/composables/useWindOverlay'
import { useMapControls, useTabLayers } from '@/composables/useMapControls'
import { useMarkerHighlight } from '@/composables/useMarkerHighlight'
import { useAnalysisPois } from '@/composables/useAnalysisPois'
import { useAirChartDock } from '@/composables/useAirChartDock'
import { useAirDockHeight } from '@/composables/useAirDockHeight'
import { useAnalysisPreferences } from '@/composables/useAnalysisPreferences'
import { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import { usePlaceComparison, type ComparisonSide } from '@/composables/usePlaceComparison'
import { usePlaceComparisonView } from '@/composables/usePlaceComparisonView'
import { useComparisonGeometry } from '@/composables/useComparisonGeometry'
import { useComparisonMarkers } from '@/composables/useComparisonMarkers'
import { useAnalysisHeader } from '@/composables/useAnalysisHeader'
import { useComparisonPanel } from '@/composables/useComparisonPanel'
import { useComparisonSession } from '@/composables/useComparisonSession'
import { useSidebarWidth } from '@/composables/useSidebarWidth'
import { useSheetLayout } from '@/composables/useSheetLayout'
import { useAnalysisSheet } from '@/composables/useAnalysisSheet'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'
import { useSatelliteDisplay } from '@/composables/useSatelliteDisplay'
import { useNdviComparison } from '@/composables/useNdviComparison'
import { useSatelliteDateSwipe } from '@/composables/useSatelliteDateSwipe'
import SatelliteDateDivider from '@/components/place-analysis/SatelliteDateDivider.vue'
import { useObjectOverlay, useAirOverlay } from '@/composables/useMarkerOverlays'
import '../../css/place-analysis.css'

const AirStationList = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/AirStationList.vue') })
const MapLayersPanel = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/MapLayersPanel.vue') })
const PlaceAnalysisWind = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisWind.vue') })
const PlaceBuildingStats = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceBuildingStats.vue') })
const PlaceAnalysisGuide = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisGuide.vue') })
const PlaceAnalysisAir = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisAir.vue') })
const SatelliteControls = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/SatelliteControls.vue') })
const NdviPairControls = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/NdviPairControls.vue') })
const PlaceNdviLegend = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceNdviLegend.vue') })
const DiningPanel = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/DiningPanel.vue') })
const PlaceAnalysisResults = defineAsyncComponent({ ...panelOptions, loader: () => import('@/components/place-analysis/PlaceAnalysisResults.vue') })

const { vegetationEnabled, placeComparisonEnabled } = useAnalysisPreferences()
const analysis = usePlaceAnalysis({ satelliteEnabled: vegetationEnabled.value })
const { cancelledBlocks } = analysis
const comparison = usePlaceComparison()
const { open: comparing, active: comparisonSide, second: secondPlace } = comparison
const secondSearch = useTemplateRef<InstanceType<typeof LocalAddressSearch>>('secondSearch')
const compareButton = useTemplateRef<HTMLButtonElement>('compareButton')
const comparisonView = usePlaceComparisonView(comparison, vegetationEnabled)
const {
    searchingSecond, pickingSecond, comparisonTarget, comparingFirstSelection,
    comparisonLabels, sharedComparisonZone, comparisonBoth, openComparisonBlocks, comparisonMapLayer,
    comparisonNdviLayer, comparisonAirOpen, comparisonCategory, comparisonStation,
    comparisonLetter, showingSecond, toggleComparisonBlock, secondPoi, secondHighlight,
} = comparisonView
const sheet = useAnalysisSheet()
const { mobile, position: sheetPosition, dragHeight: sheetDragHeight } = sheet
const preferences = useTemplateRef<InstanceType<typeof AnalysisPreferences>>('preferences')

function setVegetationEnabled(enabled: boolean) {
    session.setSatelliteEnabled(enabled)
    if (!enabled) {
        resetSatelliteDisplay()
        closeDateSwipe()
        satelliteMode.value = 'ndvi'
        selectedBands.value = []
        delete manual.satellite
        if (activeTab.value === 'satellite') activeTab.value = 'overview'
        if (comparisonNdviLayer.value) comparisonMapLayer.value = null
    }
}
const primary = usePrimarySelection(analysis, vegetationEnabled, {
    resolveAddress: address => pickingSecond.value ? acceptSecondAddress(address) : acceptLocalAddress(address),
    clearAddress: () => search.clearAddress(),
    started: showAnalysis,
    radiusChanged: () => session.syncComparisonRadius(),
})
const {
    place, hasSelection, requests, replacingSelection, hasFreePoint, analysisPlaceLabel,
    referencePoint, pointReference, showPointReference, firstPointLandmark,
    acceptGeocodingSelection, commitRadius,
} = primary
const {
    checkingSelection, showSelectionProgress, selectionIssue,
    pickMode, moveMode, pendingPoint, drafting,
} = primary.draft
const { candidates: pointCandidates, status: pointStatus, transitionPending, transitionError } = pointReference
const {
    radius, nextRadius, appliedRadius, realDate, satelliteNeedsRadius, airData, analysisLoading,
    geocodingAuthorizationExpired, selectionError, authorizationBlocked,
    retireGeocodingSelection, loadBlock, resumeAnalysis, chooseSatelliteDate,
} = requests
const {
    displayedGeometry, geometryStale, satelliteCatalog, satelliteStaleRadius, satelliteData,
    satelliteLayers, comparisonSatelliteCatalog,
} = requests.mapData
const search = useAnalysisSearch(primary.draft, () => mapRef.value?.restorePendingPoint())
const {
    searchMode, localSearchRef, geocodingPreview,
} = search
const realPoi = computed(() => analysis.blocks.poi.response?.blocks.poi)
const secondInput = comparison.state.input
const { PlaceComparisonPanel, loadFailed: comparisonLoadFailed, focusComparison } = useComparisonPanel(comparing)
const session = useComparisonSession(primary, analysis, comparison, comparisonView, {
    placeComparisonEnabled, vegetationEnabled, focusComparison,
    showPanel() {
        sheet.open()
        if (mobile.value) sheetPosition.value = 'full'
        focusComparison()
    },
    clearSearch: () => secondSearch.value?.clearDraft(),
    endPicking() {
        sheet.endPicking()
        void nextTick(() => mapRef.value?.fitContext())
    },
})
const {
    firstSummary, secondSummary, comparisonRetryable, comparisonPointCoordinates, secondQuery,
    acceptLocalAddress, acceptSecondAddress, cancelSecondSelection,
    openComparison, changeComparisonRadius, setSharedComparisonZone, retryComparison,
} = session
function closeComparison(restoreFocus = true) {
    session.close()
    if (restoreFocus) void nextTick(() => (compareButton.value ?? document.getElementById(`pa-tab-${activeTab.value}`))?.focus())
}
function showComparisonLayer(block: AnalysisBlockKey) {
    comparisonMapLayer.value = block
    if (mobile.value) {
        showMapAndFocus()
    }
    void nextTick(() => mapRef.value?.fitContext())
}
function setComparisonSide(side: ComparisonSide | 'both', fromCard = false) {
    comparisonView.showSide(side)
    if (mobile.value && fromCard) {
        showMapAndFocus()
    } else if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
    void nextTick(() => mapRef.value?.fitContext())
}
function startComparisonSelection(side: ComparisonSide, mode: 'address' | 'point') {
    cancelSecondSelection(false)
    comparisonView.startSelection(side, mode)
    if (mode === 'address') void nextTick(() => secondSearch.value?.focusInput())
    else enterPointMode('pick')
}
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
const geometry = useComparisonGeometry({
    map: analysis.comparisonMap, point: place, radius: appliedRadius, layers: satelliteLayers,
    displayedGeometry, stale: computed(() => geometryStale.value || replacingSelection.value),
}, comparison, comparisonView)
const {
    firstCenter, mapFrame, comparisonOverlay, sameComparisonPoint,
    comparisonZones, comparisonZonePhase, retryComparisonZones, comparisonRasters,
} = geometry
const {
    satelliteOverlay: normalSatelliteOverlay, satelliteAvailable, satelliteLabel, previewAvailable, activeSatelliteLegend,
    ndviLegendVisible, satelliteMode, satelliteScope, satelliteOpacity, togglePreview, resetSatelliteDisplay,
} = useSatelliteDisplay(requests.mapData, geometry, comparison, comparisonView, activeTab, replacingSelection, vegetationEnabled, showSatellite)
const dateContext = computed(() => vegetationEnabled.value && activeTab.value === 'satellite' && !comparing.value && !replacingSelection.value
    && !drafting.value && !mapFrame.value.stale && !!mapFrame.value.area && !satelliteNeedsRadius.value
    && satelliteStaleRadius.value === null && satelliteMode.value === 'ndvi')
const {
    dateB, pair: swipePair, available: swipeAvailable,
    overlay: swipeOverlay, position: swipePosition, setDateB, swap: swapDates,
} = useSatelliteDateSwipe(
    requests.mapData,
    () => dateContext.value && showSatellite.value,
    realDate, chooseSatelliteDate,
)
const comparisonDates = useNdviComparison(analysis.input, () => analysis.blocks.satellite.response,
    () => dateContext.value && !geocodingAuthorizationExpired.value, realDate, dateB)
const classMode = computed(() => comparisonDates.active && activeTab.value === 'satellite' && !comparing.value && satelliteMode.value === 'ndvi')
const dateSwipe = computed(() => classMode.value ? null : swipeOverlay.value)
const fullSwipeBounds = [0, 1] as const
const swipeBounds = computed(() => satelliteScope.value === 'territory' ? fullSwipeBounds : mapRef.value?.dateSwipeBounds ?? null)
const swipeFraction = computed(() => {
    const [left, right] = swipeBounds.value ?? fullSwipeBounds
    return left + (right - left) * swipePosition.value / 100
})
const selectedBands = ref<number[]>([])
const currentObservation = computed(() => satelliteNeedsRadius.value || satelliteStaleRadius.value !== null
    ? undefined : satelliteData.value?.selected)
const satelliteOverlay = computed(() => {
    const base = normalSatelliteOverlay.value
    if (classMode.value) return { ...base, layers: null, scope: 'circle' as const,
        classes: base.visible && dateContext.value ? comparisonDates.raster : null }
    const bands = activeSatelliteLegend.value && selectedBands.value.length && !comparing.value
        && activeTab.value === 'satellite' && base.mode === 'ndvi' ? ndviBands(activeSatelliteLegend.value) : []
    const ndviColors = selectedBands.value.length === bands.length ? '' : selectedBands.value
        .flatMap(index => bands[index]?.colors ?? []).map(color => color.slice(1).toLowerCase()).join('-')
    return dateSwipe.value
        ? { ...base, ndviColors, dateSwipe: { ...dateSwipe.value, fraction: swipeFraction.value }, layers: null }
        : { ...base, ndviColors }
})
const draftAnalysisRadius = computed(() => pickingSecond.value && !comparingFirstSelection.value ? secondInput.value?.radius_m ?? appliedRadius.value : nextRadius.value)
const diningLayer = ref<DiningPlace[] | null>(null)
const dining = computed(() => analysis.blocks.poi.phase !== 'loading' && analysis.blocks.poi.response?.radius_m === appliedRadius.value
    ? realPoi.value?.dining : undefined)
const pois = useAnalysisPois(realPoi, activeTab, comparing, showObjects)
const {
    activeCategory, availablePoiCategories, failedPoiCategories, shownPoiCategories, selectedPoiId, highlightedPoi,
    observations, applyPreset, listedPois, hiddenMapCategories, mapPois, selectCategory, togglePoiCategory, highlightPoi,
} = pois
const history = useAnalysisAirHistory(airData, () => analysis.blocks.air.phase === 'loading', () => loadBlock('air'))
const {
    selectedStationId, stationContext, nearestMappedStation, mapStations, historyStation, historyState, loadHistory,
    pickedHour, chartOnly, explicitHour, defaultHour, selectedHour, hourState, loadHour, hourRows, airRange, dailyAirState, loadDailyAir,
} = history
const markers = useComparisonMarkers({ mapPois, hiddenMapCategories, mapStations, airData, firstSummary, secondSummary }, comparison, comparisonView)
const {
    objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible,
    toggleMapCategory, setMapCategories, focusComparisonCategory,
} = useObjectOverlay(pois, markers, comparisonView, activeTab, comparing)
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
const windEnabled = computed(() => comparing.value
    ? !!secondPlace.value && comparisonAirOpen.value : showWind.value && activeTab.value === 'air')
const windMapVisible = computed(() => !comparing.value && windEnabled.value && !drafting.value && !geocodingPreview.value)
const wind = useWindOverlay(windEnabled, windMapVisible, firstCenter, () => {
    const station = historyStation.value
    return showStations.value && hasSelection.value && station?.crs === 'EPSG:4326' ? station : null
}, () => mapRef.value?.keepStationClearOfWind())

const {
    windStationLine, windArrow, mobileWindLabel, roseOpen, stationSide,
    currentWind, retryCurrentWind, windRose, retryWindRose,
} = wind
const { highlighted: highlightedStation, highlight: highlightStation } = useMarkerHighlight([activeTab, mapStations, showStations, comparing, selectedStationId])
const airOverlay = useAirOverlay(history, markers, comparisonView, wind, showStations, comparing)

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
    if (mobile.value && comparing.value && comparisonBoth.value) mapRef.value?.fitContext()
}, { flush: 'post' })
const sheetHidden = computed(() => mobile.value && drafting.value)
const {
    sidebarCollapsed, sidebarHidden, sidebarAction, skipToResults, showMapAndFocus, openResults,
    sheetClosed, sheetLabels, sheetAction, sheetInset,
    mapBottomInset, collapseSheet, revealMobileMap,
} = useSheetLayout(sheet, sheetHidden, hasSelection, () => mapRef.value?.focusMap())

function changeSatelliteMode(mode: SatelliteMode) {
    if (satelliteMode.value === mode) return
    if (mode === 'snapshot') closeDateSwipe()
    satelliteMode.value = mode
    if (showSatellite.value && previewAvailable.value) revealMobileMap()
}

function changeSatelliteScope(scope: 'territory' | 'circle') {
    if (satelliteScope.value === scope) return
    satelliteScope.value = scope
    if (showSatellite.value && previewAvailable.value) revealMobileMap()
}
function toggleSatellitePreview() {
    if (!togglePreview() || !mobile.value) return
    showMapAndFocus()
    void nextTick(() => mapRef.value?.fitContext())
}
function changeDateB(date: string) {
    setDateB(date)
    if (!dateB.value) return
    satelliteMode.value = 'ndvi'
    if (!showSatellite.value || satelliteOpacity.value === 0) togglePreview()
    if (!swipeAvailable.value) return
    if (mobile.value) showMapAndFocus()
    void nextTick(() => {
        mapRef.value?.fitContext()
        document.getElementById('pa-ndvi-swipe-range')?.focus({ preventScroll: true })
    })
}
function closeDateSwipe(fromMap = false) {
    setDateB('')
    if (fromMap) {
        if (mobile.value) mapRef.value?.focusMap()
        else void nextTick(() => document.getElementById('pa-sat-date-b')?.focus())
    }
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
    radius: !comparing.value && !!displayedGeometry.value?.analysis_area,
    satellite: classMode.value ? !!comparisonDates.raster : satelliteAvailable.value || !!dateSwipe.value,
}))

const checkedLayers = computed<Record<AnalysisLayer, boolean>>(() => ({
    objects: allMapCategoriesVisible.value,
    stations: showStations.value,
    satellite: showSatellite.value || !!dateSwipe.value,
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
    requests.resetPlace(comparingFirstSelection.value && !!secondPlace.value)
    selectedBands.value = []
    selectedStationId.value = null
    resetSatelliteDisplay()
    swipePosition.value = 50
    stationContext.value = null
    pickedHour.value = null
}, { flush: 'sync' })
function selectTab(tab: AnalysisTab) {
    if (!hasSelection.value) return
    if (comparing.value) closeComparison(false)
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
    if (comparisonBoth.value || showingSecond.value || id.startsWith('dining:')) {
        secondPoi.value = id
        mapRef.value?.centerPoi(id)
        return
    }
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
        mapRef, sheet, session, search, pickingSecond, draftAnalysisRadius, focusPlaceControl,
        closeMenus(entering) {
            placeMenuOpen.value = false
            mapRef.value?.closeMenus()
            if (entering) {
                search.dismissModeMenu()
                radiusOpen.value = false
            }
        },
    })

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
    if (comparing.value) {
        comparisonStation.value = id
        return
    }
    openResults()
    selectTab('air')
    selectStation(id)
}

const canReturnToArea = computed(() => !comparing.value && !drafting.value && !geocodingPreview.value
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
    <div class="pa-page" :class="{ 'is-comparing': comparing }" @pointerdown="closeHeaderPopovers">
        <a class="pa-skip" href="#pa-panel" @click="skipToResults">К содержанию анализа</a>
        <AnalysisHeader :header="header" :search="search" :comparing="comparing" :draft="mapDraft"
            :selection="{ label: analysisPlaceLabel, selected: hasSelection, free: hasFreePoint, replacing: replacingSelection }"
            :reference-point="pickingSecond ? null : referencePoint" :selection-error="selectionError"
            v-model:radius="radius" :next-radius="nextRadius" @commit="commitRadius"
            @activate="activatePlaceControl" @pick="enterPointMode" @point="onMapPoint"
            @local="acceptLocalAddress" @geocoded="acceptGeocodingSelection"
            @retire="retireGeocodingSelection" @authorization-expired="geocodingAuthorizationExpired = $event">
            <template #reference>
                <PointAddressReference v-if="showPointReference" :candidates="pointCandidates" :status="pointStatus"
                    :transition-pending="transitionPending" :transition-error="transitionError"
                    @analyze="pointReference.analyzeAddress" @retry="pointReference.retry" />
            </template>
            <AnalysisPreferences ref="preferences" v-model:open="preferencesOpen" v-model:theme="siteTheme"
                v-model:comparison="placeComparisonEnabled" :vegetation-enabled="vegetationEnabled" @vegetation="setVegetationEnabled" />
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
                    <AnalysisTabs v-if="hasSelection && !comparing" :active-tab="activeTab" :vegetation-enabled="vegetationEnabled"
                        :blocks="analysis.blocks" :partial-poi="failedPoiCategories.length > 0" @select="selectTab" />

                    <div v-if="comparing" class="pa-panel__details">
                        <div class="pa-panel__scroll">
                            <PlaceComparisonPanel v-if="PlaceComparisonPanel"
                                :first="{ label: firstPointLandmark ? `Ориентир: ${firstPointLandmark}` : analysisPlaceLabel,
                                    radius: appliedRadius, summary: firstSummary, catalog: comparisonSatelliteCatalog,
                                    coordinates: comparisonPointCoordinates.a, retryable: comparisonRetryable.a }"
                                :second="{ label: secondPlace?.landmark ? `Ориентир: ${secondPlace.landmark}` : secondPlace?.label ?? null,
                                    radius: secondInput?.radius_m ?? null, summary: secondSummary, catalog: comparison.satelliteCatalog.value,
                                    coordinates: comparisonPointCoordinates.b, retryable: comparisonRetryable.b }"
                                :date-a="realDate || null" :can-edit-a="!geocodingAuthorizationExpired && !replacingSelection"
                                :can-edit-date-a="!satelliteNeedsRadius && satelliteStaleRadius === null"
                                :open-blocks="openComparisonBlocks" :category="comparisonCategory"
                                :relation="{ zones: comparisonZones, phase: comparisonZonePhase, samePlace: sameComparisonPoint }"
                                :map-layer="comparisonMapLayer" :vegetation="vegetationEnabled" :choosing="searchingSecond || pickingSecond"
                                :shared-zone="sharedComparisonZone" :labels="comparisonLabels"
                                @open-controls="mobile && (sheetPosition = 'full')"
                                @close="closeComparison" @choose="startComparisonSelection"
                                @radius="changeComparisonRadius" @date="chooseSatelliteDate" @retry="retryComparison" @shared-zone="setSharedComparisonZone"
                                @toggle-block="toggleComparisonBlock" @show-map="showComparisonLayer" @show-place="setComparisonSide($event, true)"
                                @category="focusComparisonCategory" @retry-zones="retryComparisonZones">
                                <div v-if="searchingSecond" class="pa-comparison__search">
                                    <LocalAddressSearch ref="secondSearch" v-model:query="secondQuery" :enabled="true"
                                        id-prefix="pa-local-b" :label="`Поиск адреса места ${comparisonLetter(comparisonTarget)}`" :allow-external="false" @selected="acceptSecondAddress" />
                                    <p v-if="selectionIssue" class="pa-note" role="status">{{ selectionIssue === 'outside'
                                        ? 'Место должно быть в пределах Красноярска.' : 'Не удалось проверить место. Повторите выбор.' }}</p>
                                    <button type="button" class="pa-outline" @click="cancelSecondSelection()">Отмена выбора адреса {{ comparisonLetter(comparisonTarget) }}</button>
                                </div>
                                <template #wind>
                                    <PlaceAnalysisWind v-if="windEnabled" :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="null"
                                        @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                                </template>
                            </PlaceComparisonPanel>
                            <section v-else class="pa-comparison">
                                <h2 id="pa-comparison-title" tabindex="-1">Сравнение мест</h2>
                                <p role="status">{{ comparisonLoadFailed ? 'Не удалось загрузить сравнение.' : 'Загружаем сравнение…' }}</p>
                                <button type="button" @click="closeComparison()">Вернуться к анализу</button>
                            </section>
                        </div>
                    </div>
                    <AnalysisStart v-else-if="!hasSelection" :drafting="pickMode || !!pendingPoint">
                        <PlaceBuildingStats v-if="mapRef?.viewportBuildingStats" class="pa-card pa-card--analysis is-ready"
                            v-bind="mapRef.viewportBuildingStats" @retry="mapRef?.retryBuildings()" />
                    </AnalysisStart>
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
                                <button v-if="placeComparisonEnabled && activeTab === 'overview'" ref="compareButton" type="button" class="pa-outline pa-sheet-compare"
                                    @click="openComparison">Сравнить с другим местом</button>
                            </div>
                            <PlaceAnalysisWind v-if="mobile && windEnabled" class="pa-wind--sheet"
                                :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="showingSecond ? null : stationSide"
                                @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                            <div v-if="!mobile" class="pa-result-heading">
                                <h1>{{ analysisPlaceLabel }}</h1>
                                <button v-if="placeComparisonEnabled && activeTab === 'overview'" ref="compareButton" type="button"
                                    class="pa-outline pa-overview-compare" @click="openComparison"><ArrowLeftRight :size="16" aria-hidden="true" />Сравнить с другим местом</button>
                            </div>
                            <PlaceAnalysisGuide v-if="activeTab !== 'overview'" :key="activeTab" :topic="activeTab" :coverage="currentObservation?.coverage" />
                            <PlaceAnalysisResults :tab="activeTab" :blocks="analysis.blocks" :cancelled-blocks="cancelledBlocks"
                                :failed-categories="failedPoiCategories"
                                :category="activeCategory" :enabled-categories="shownPoiCategories"
                                :poi-list="{ items: listedPois, observations, selectedPoi: selectedPoiId, highlightedPoi, mappedPois: mapPois,
                                    inViewPoiIds: mapRef?.mapReady ? mapRef.visiblePoiIds : null }"
                                :available-categories="availablePoiCategories"
                                :applied-radius="appliedRadius" :can-load="!!analysis.input.value"
                                :vegetation-enabled="vegetationEnabled" :satellite-stale-radius="satelliteStaleRadius"
                                :satellite-needs-radius="satelliteNeedsRadius" :can-load-satellite="!geocodingAuthorizationExpired" :satellite-catalog="satelliteCatalog"
                                @load="loadBlock" @open="openAnalysisTab" @poi="selectPoi" @highlight-poi="highlightPoi" @category="selectCategory" @toggle-category="togglePoiCategory" @preset="applyPreset"
                                @vegetation-settings="preferences?.openVegetationSettings()">
                                <template #dining>
                                    <DiningPanel v-if="dining?.data" :key="analysis.blocks.poi.response?.calculated_at" :data="dining.data"
                                        @layer="diningLayer = $event" @focus="place => nextTick(() => mapRef?.focusDining(place))" />
                                </template>
                                <template #air-history="{ stations, nearestStation, expanded, setExpanded }">
                                    <AirStationList :stations="stations" :nearest-station="nearestStation"
                                        :expanded="expanded" @update:expanded="setExpanded"
                                        :highlighted-station="highlightedStation" @highlight="highlightStation"
                                        :selected-station="selectedStationId" :air-hour-rows="hourRows" :air-hour="selectedHour"
                                        :chart-only="chartOnly" :explicit-hour="explicitHour" :default-air-hour="defaultHour" :hour-phase="hourState.phase"
                                        @station="selectStation" @clear-air-hour="pickedHour = null" @retry-hour="loadHour" />
                                    <p v-if="expanded && historyStation && !desktopChartDocked" class="pa-note" data-history-station>
                                        График станции «{{ historyStation.name }}»
                                    </p>
                                    <div ref="inlineAirHistory"></div>
                                </template>
                                <template #satellite-controls="{ catalog, failed, disabled }">
                                    <SatelliteControls :catalog="catalog" :failed="failed" :disabled="disabled"
                                        :swipe="{ dateB, pair: swipePair, available: swipeAvailable }" v-model:opacity="satelliteOpacity"
                                        @date-b="changeDateB" @swap="swapDates"
                                        :date="realDate" :satellite-mode="satelliteMode" :satellite-scope="satelliteScope" :applied-radius="appliedRadius"
                                        :class-mode="classMode" :preview-available="classMode ? !!comparisonDates.raster : previewAvailable"
                                        :preview-visible="showSatellite && satelliteOpacity > 0" @preview="toggleSatellitePreview"
                                        @date="chooseSatelliteDate" @satellite-mode="changeSatelliteMode" @satellite-scope="changeSatelliteScope">
                                        <NdviPairControls v-if="satelliteMode === 'ndvi' && !disabled && (swipePair?.common_pixels || classMode)"
                                            :comparison="comparisonDates" />
                                    </SatelliteControls>
                                </template>
                                <template #satellite-legend>
                                    <section v-if="!classMode && (ndviLegendVisible || dateSwipe && satelliteOpacity > 0) && activeSatelliteLegend" class="pa-legend" aria-label="Цвета NDVI на карте">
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
                <div v-if="comparing && secondPlace && !pickingSecond && !searchingSecond" class="pa-comparison-map" role="group" aria-label="На карте">
                    <span aria-hidden="true">На карте</span>
                    <button v-for="side in comparisonLabels.order" :key="side" type="button"
                        :aria-pressed="!comparisonBoth && comparisonSide === side" :aria-label="`Показать ${comparisonLetter(side)} на карте`"
                        @click="setComparisonSide(side)">{{ comparisonLetter(side) }}</button>
                    <button type="button" :aria-pressed="comparisonBoth" @click="setComparisonSide('both')">Оба</button>
                </div>
                <SatelliteDateDivider v-if="dateSwipe && satelliteOpacity > 0 && swipeBounds" :date-a="realDate" :date-b="dateB"
                    :position="swipePosition" :fraction="swipeFraction" :bounds="swipeBounds"
                    @slide="swipePosition = $event" @close="closeDateSwipe(true)" />
                <PlaceAnalysisMap
                    ref="mapRef"
                    :dining="!comparing && !drafting && dining?.data && activeTab === 'objects' ? diningLayer : null"
                    :objects="objectOverlay" :air="airOverlay" :satellite="satelliteOverlay"
                    :has-selection="hasSelection"
                    :center="mapFrame.center"
                    :comparison="comparisonOverlay"
                    :bottom-inset="mapBottomInset"
                    :covered-bottom="sheetInset"
                    :analysis-area="mapFrame.area"
                    :show-place-pin="hasSelection && !moveMode"
                    :geometry-stale="mapFrame.stale"
                    :analysis-bounds="mapFrame.bounds"
                    :radius="mapFrame.radius"
                    :show-radius="comparing || showRadius"
                    :show-service-boundary="showServiceBoundary"
                    :layer-order="layerOrder"
                    :address-preview="searchingSecond ? secondSearch?.preview : pickMode || moveMode || searchMode !== 'local' ? null : localSearchRef?.preview"
                    @open-wind="focusWindSummary"
                    :draft="mapDraft"
                    @select-point="onMapPoint"
                    @drag-point="onPointDrag"
                    @highlight-address="(id, source) => (searchingSecond ? secondSearch : localSearchRef)?.highlightFromMap(id, source)"
                    @select-address="(searchingSecond ? secondSearch : localSearchRef)?.choose($event)"
                    @cancel-pick="cancelPoint"
                    @select-poi="selectPoiFromMap"
                    @highlight-poi="(id, source) => comparing ? secondHighlight = id : highlightPoi(id, source)"
                    :highlighted-station="comparing ? null : highlightedStation" @highlight-station="highlightStation"
                    @select-station="selectStationFromMap"
                    @retry-satellite="showingSecond ? comparison.retry('satellite') : loadBlock('satellite')"
                >
                    <template #layers>
                        <MapLayersPanel :order="availableLayerOrder" :checked="checkedLayers" :manual="manual"
                            :comparing="comparing" :radius="mapFrame.radius"
                            :categories="{ available: availableMapCategories, hidden: hiddenMapCategories, partial: someMapCategoriesVisible && !allMapCategoriesVisible }"
                            :satellite="{ label: classMode ? (comparisonDates.mode === 'zones' ? 'Зоны NDVI' : 'Изменения NDVI') : satelliteLabel, needsRadius: satelliteNeedsRadius, hasRasters: !!comparisonRasters.length,
                                legendVisible: !classMode && ndviLegendVisible, legend: activeSatelliteLegend }"
                            :air="{ active: !comparing && activeTab === 'air', mapped: !!mapStations.length, hasStations: !!airData?.stations.length,
                                arrow: !!windArrow, line: !!windStationLine, area: !!displayedGeometry?.analysis_area }"
                            v-model:comparison-layer="comparisonMapLayer" v-model:opacity="satelliteOpacity"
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
                    <template v-if="!comparing && stationToShow" #station-action>
                        <button v-if="stationToShow" class="pa-outline" type="button" @click="showStationOnMap">{{ stationToShow.label }}</button>
                    </template>
                </PlaceAnalysisMap>

                <PlaceAnalysisWind v-if="!mobile && !comparing && windMapVisible" ref="mapWindCard" class="pa-wind--map"
                    :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="showingSecond ? null : stationSide"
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
                    :point-reference="pointReference" :target="pickingSecond ? comparisonLetter(comparisonTarget) : null"
                    :allow-compare="placeComparisonEnabled && !pickingSecond && !moveMode"
                    :replace-label="secondPlace ? comparisonLetter('b') : null" @cancel="cancelPoint" @confirm="confirmPoint" />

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
