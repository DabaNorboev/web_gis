<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, type Component } from 'vue'
import {
    BusFront, Camera, ChevronDown, ChevronRight, ChevronUp, CircleDashed, Layers, LayoutDashboard,
    Leaf, Map as MapIcon, MapPin, Minus, Pill, Plus, RadioTower, RotateCw, Satellite, Search, SlidersHorizontal,
    ShoppingBasket, Trees, TriangleAlert, Wind, X, Baby, GraduationCap,
} from '@lucide/vue'
import { useMapTheme } from '@/composables/useMapTheme'
import { mapThemes } from '@/utils/mapTheme'
import PlaceAnalysisMap from '@/components/place-analysis/PlaceAnalysisMap.vue'
import { categoryMeta, categoryOrder, type AnalysisLayer, type AnalysisTab, type PlaceSelection, type AnalysisPoint, type PoiCategory, type SatelliteMode } from '@/place-analysis'
import LocalAddressSearch from '@/components/place-analysis/LocalAddressSearch.vue'
import PointAddressReference from '@/components/place-analysis/PointAddressReference.vue'
import { useAnalysisPointAddress } from '@/composables/useAnalysisPointAddress'
import { geocodingAddressLabel, localAddressLabel } from '@/utils/addressLabels'
import type { AnalysisAddress } from '@/types/placeAnalysis'
import GeocodingSearch from '@/components/place-analysis/GeocodingSearch.vue'
import type { GeocodingSelection } from '@/types/geocoding'
import PlaceAnalysisResults from '@/components/place-analysis/PlaceAnalysisResults.vue'
import PlaceAnalysisAir from '@/components/place-analysis/PlaceAnalysisAir.vue'
import PlaceAnalysisGuide from '@/components/place-analysis/PlaceAnalysisGuide.vue'
import { useAirSnapshotRequest } from '@/composables/useAirSnapshotRequest'
import { checkPlaceServiceArea, fetchAirSnapshotHour, fetchAirStationHistory } from '@/api/placeAnalysis'
import { ApiRequestError } from '@/api/errors'
import { airHourLabel } from '@/utils/airObservation'
import { useAirDockHeight } from '@/composables/useAirDockHeight'
import { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import { useSidebarWidth } from '@/composables/useSidebarWidth'
import type {
    AnalysisBlockKey, PlaceAnalysisInput, PlaceAnalysisResponse, SatelliteData, SatelliteRasterSource,
} from '@/types/placeAnalysis'
import { satelliteLayerLabel } from '@/utils/satellite'
import '../../css/place-analysis.css'

const searchMode = ref<'local' | 'geoapify'>('local')
const searchQuery = ref('')
const searchModeOpen = ref(false)
const searchModeToggle = useTemplateRef<HTMLButtonElement>('searchModeToggle')
const analysis = usePlaceAnalysis()
const hasSelection = ref(false)
const displayedGeometry = shallowRef<PlaceAnalysisResponse | null>(null)
const geometryStale = computed(() => !!displayedGeometry.value && (radiusPending.value || !analysis.map.value))
const realDate = ref('')
const localSearchRef = ref<InstanceType<typeof LocalAddressSearch> | null>(null)
const geocodingRef = useTemplateRef('geocodingRef')
const geocodingSelection = shallowRef<GeocodingSelection | null>(null)
const geocodingAuthorizationExpired = ref(false)
const geocodingPreview = shallowRef<AnalysisPoint | null>(null)
const geocodingStreetPreview = ref(false)

function previewGeocoding(point: AnalysisPoint | null, street: boolean) {
    geocodingPreview.value = point
    geocodingStreetPreview.value = street
}
const selectionError = computed(() => Object.values(analysis.blocks).find(b => ['SELECTION_EXPIRED', 'SNAPSHOT_EXPIRED'].includes(b.error?.code ?? ''))?.error?.code ?? null)
function acceptGeocodingSelection(value: GeocodingSelection) {
    cancelSelectionCheck()
    const same = geocodingSelection.value?.selection_id === value.selection_id
    geocodingAuthorizationExpired.value = false
    geocodingSelection.value = value
    if (same) {
        const retry = (['poi', 'satellite', 'air'] as const).filter(key => analysis.blocks[key].phase === 'loading' || analysis.blocks[key].error?.code === 'SELECTION_EXPIRED')
        syncInput()
        for (const key of retry) void analysis.load(key)
        return
    }
    place.value = { id: value.selection_id, label: value.place.label, ...value.place.point }
    hasSelection.value = true; pendingPoint.value = null; pickMode.value = false
    runAnalysis()
}
const realPoi = computed(() => analysis.blocks.poi.response?.blocks.poi)
const airData = computed(() => {
    const block = analysis.blocks.air.response?.blocks.air
    return block?.status === 'READY' ? block.data : null
})
const satelliteCatalog = shallowRef<SatelliteData | null>(null)
const satelliteData = computed<SatelliteData | null>(() => {
    const block = analysis.blocks.satellite.response?.blocks.satellite
    return block?.status === 'READY' ? block.data : null
})
const satelliteSelected = computed(() => satelliteData.value?.selected ?? null)
const satelliteLayers = computed<Partial<Record<'true-color' | 'ndvi', SatelliteRasterSource>> | null>(() => satelliteSelected.value?.layers ?? null)
const satelliteCatalogData = computed(() => satelliteData.value ?? satelliteCatalog.value)
const satelliteLegend = computed(() => satelliteCatalogData.value?.legend ?? null)
const mapCenter = computed(() => displayedGeometry.value ? displayedGeometry.value.place.point : place.value)
const realMapPois = computed(() => realPoi.value?.status === 'READY' ? realPoi.value.data.items.map(p => ({
    id: p.id, category: p.category, name: p.name ?? 'Без названия', ...p.point, distance_m: p.distance_m, geometry: p.geometry,
})) : [])
function retireGeocodingSelection() {
    if (geocodingSelection.value) geocodingSelection.value = { ...geocodingSelection.value, selection_token: '' }
    analysis.retireSelection()
}
function syncInput() {
    if (geocodingSelection.value && !geocodingSelection.value.selection_token) return
    const input: PlaceAnalysisInput | null = !hasSelection.value ? null : {
        ...(geocodingSelection.value ? { analysis_version: 2 as const, expected_place: geocodingSelection.value.place } : {}),
        place: geocodingSelection.value ? { kind: 'address', selection_token: geocodingSelection.value.selection_token } : place.value.id ? { kind: 'address', address_id: place.value.id } : { kind: 'point', lon: place.value.lon, lat: place.value.lat },
        radius_m: appliedRadius.value, ...(realDate.value ? { date: realDate.value } : {}),
    }
    analysis.setInput(input)
}
function runAnalysis() {
    if (geocodingSelection.value && (!geocodingSelection.value.selection_token || geocodingAuthorizationExpired.value)) return
    radiusOpen.value = false
    normalizeRadius()
    if (appliedRadius.value !== radius.value) satelliteCatalog.value = null
    appliedRadius.value = radius.value
    stationContext.value = null
    syncInput(); void analysis.loadAll()
    void nextTick(() => mapRef.value?.fitContext())
}
function loadBlock(key: AnalysisBlockKey) {
    syncInput()
    void analysis.load(key, { preserveResponse: key === 'air' && !!airData.value })
}
function chooseSatelliteDate(value: string) {
    if (value !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
    if (realDate.value === value) return
    // The watcher on realDate updates the request synchronously; only satellite is invalidated/loaded.
    realDate.value = value
    if (analysis.input.value) void analysis.load('satellite')
}


const tabOrder: AnalysisTab[] = ['overview', 'objects', 'satellite', 'air']
const activeTab = ref<AnalysisTab>('overview')
const cityCenter = { lon: 92.85, lat: 56.01 }
const place = ref<PlaceSelection>({ id: null, label: 'Выберите место', ...cityCenter })
const selectedAddressLabel = ref('')
const radius = ref(500)
const radiusOpen = ref(false)
const radiusToggle = useTemplateRef<HTMLButtonElement>('radiusToggle')
const appliedRadius = ref(radius.value)
const nextRadius = computed(() => {
    const value = Number(radius.value)
    return Number.isFinite(value) ? Math.min(1000, Math.max(200, Math.round(value))) : 500
})
const radiusPending = computed(() => hasSelection.value && nextRadius.value !== appliedRadius.value)
const mapRadius = computed(() => displayedGeometry.value?.radius_m ?? appliedRadius.value)
const analysisPlaceLabel = computed(() => {
    const address = geocodingSelection.value?.place.address
    if (address) return geocodingAddressLabel(address.components, address.precision.level)
    return place.value.id ? selectedAddressLabel.value : place.value.label
})
const pendingPoint = ref<AnalysisPoint | null>(null)
const pickMode = ref(false)
const referencePoint = computed(() => pendingPoint.value
    ?? (hasSelection.value && !place.value.id ? { lon: place.value.lon, lat: place.value.lat } : null))
const checkingSelection = ref(false)
const selectionIssue = ref<'outside' | 'unavailable' | null>(null)
let selectionRequest: AbortController | null = null

function cancelSelectionCheck() {
    selectionRequest?.abort()
    selectionRequest = null
    checkingSelection.value = false
    selectionIssue.value = null
}
watch([searchMode, searchQuery], cancelSelectionCheck, { flush: 'sync' })

async function validateSelection(point: AnalysisPoint, select: () => void) {
    cancelSelectionCheck()
    const controller = new AbortController()
    selectionRequest = controller
    checkingSelection.value = true
    try {
        await checkPlaceServiceArea(point, AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]))
        if (selectionRequest === controller) select()
    } catch (error) {
        if (selectionRequest !== controller) return
        selectionIssue.value = error instanceof ApiRequestError && error.code === 'OUTSIDE_SERVICE_AREA' ? 'outside' : 'unavailable'
    } finally {
        if (selectionRequest === controller) {
            selectionRequest = null
            checkingSelection.value = false
        }
    }
}

function acceptLocalAddress(address: AnalysisAddress) {
    void validateSelection(address.object, () => {
        localSearchRef.value?.clearDraft()
        geocodingRef.value?.clearSelection(); geocodingSelection.value = null
        geocodingAuthorizationExpired.value = false
        selectedAddressLabel.value = localAddressLabel(address.label, address.display)
        place.value = { id: address.id, label: address.label, lon: address.object.lon, lat: address.object.lat }
        hasSelection.value = true; pendingPoint.value = null; pickMode.value = false
        runAnalysis()
    })
}
const pointReference = useAnalysisPointAddress(referencePoint, acceptLocalAddress)
const { candidates: pointCandidates, status: pointStatus, transitionPending, transitionError } = pointReference
const activeCategory = ref<PoiCategory | 'all'>('grocery')
const enabledPoiCategories = ref<PoiCategory[]>([...categoryOrder])
const availablePoiCategories = computed(() => categoryOrder.filter(category =>
    !['school', 'kindergarten'].includes(category) || realPoi.value?.coverage?.by_category?.[category] !== undefined))
const shownPoiCategories = computed(() => availablePoiCategories.value.filter(category => enabledPoiCategories.value.includes(category)))
const selectedPoiId = ref<string | null>(null)
const selectedStationId = ref<string | null>(null)
const stationContext = shallowRef<AnalysisPoint | null>(null)
const mapStations = computed(() => airData.value?.stations.flatMap(station =>
    station.crs === 'EPSG:4326' ? [{ id: station.id, name: station.name, lon: station.lon, lat: station.lat }] : [],
) ?? [])
const historyStation = computed(() => airData.value?.stations.find(station => station.id === selectedStationId.value) ?? null)
const airSnapshotVersion = computed(() => airData.value?.snapshot_version ?? null)
const { state: historyState, load: loadHistory } = useAirSnapshotRequest(
    airSnapshotVersion,
    computed(() => historyStation.value?.id ?? null),
    (snapshot_version, station_id, signal) => fetchAirStationHistory({ snapshot_version, station_id }, signal),
)
const pickedHour = ref<string | null>(null)
const explicitHour = computed(() => {
    const window = airData.value?.window_raw
    const hour = pickedHour.value
    return window && hour && hour >= window.begin_inclusive && hour < window.end_exclusive ? hour : null
})
const defaultHour = computed(() => airData.value?.last_numeric_observed_at_raw ?? null)
const selectedHour = computed(() => explicitHour.value ?? defaultHour.value)
const { state: hourState, load: loadHour } = useAirSnapshotRequest(
    airSnapshotVersion,
    selectedHour,
    (snapshot_version, observed_at_raw, signal) => fetchAirSnapshotHour({
        snapshot_version, observed_at_raw, station_ids: airData.value?.stations.map(station => station.id) ?? [],
    }, signal),
)
const hourRows = computed(() => {
    const state = hourState.value
    return state.phase === 'ready' && state.data.snapshot_version === airSnapshotVersion.value
        && state.data.observed_at_raw === selectedHour.value
        ? new Map(state.data.rows.map(row => [row.station_id, row]))
        : null
})
function clearPickedHour() {
    pickedHour.value = null
    mapRef.value?.focusMap()
}
const chartDocked = ref(false)
const airRange = ref<'recent' | 'archive'>('recent')
const inlineAirHistory = useTemplateRef('inlineAirHistory')
const airDockPanel = useTemplateRef('airDockPanel')
const airDockContent = useTemplateRef('airDockContent')
const chartTarget = computed(() => chartDocked.value ? '#pa-air-dock' : inlineAirHistory.value)
const workspace = ref<HTMLElement | null>(null)
const mapWorkspace = useTemplateRef<HTMLElement>('mapWorkspace')
const airDock = useAirDockHeight(mapWorkspace)
const { height: airDockHeight, min: airDockMin, max: airDockMax, dragging: airDockDragging } = airDock
const sidebar = useSidebarWidth(workspace, 'analysis')
const { enabled: sidebarResizable, width: sidebarWidth, bounds: sidebarBounds, style: sidebarStyle, dragging: sidebarDragging } = sidebar
const satelliteMode = ref<SatelliteMode>('ndvi')
const satelliteOpacity = ref(0.7)
const showObjects = ref(true)
const showSatellite = ref(true)
const showStations = ref(true)
const showAirHour = computed(() => (activeTab.value === 'air' || showStations.value)
    && !pickMode.value && !pendingPoint.value && !geocodingPreview.value
    && (selectedHour.value !== null || airData.value?.last_numeric_observed_at_raw === null))
const showRadius = ref(true)
const showServiceBoundary = ref(true)
const layersOpen = ref(false)
const mapSettingsOpen = ref(false)
const settingsToggle = useTemplateRef<HTMLButtonElement>('settingsToggle')
const layersToggle = useTemplateRef<HTMLButtonElement>('layersToggle')
const { theme, setTheme } = useMapTheme()
const mapTheme = computed({ get: () => theme.value, set: setTheme })

function toggleMapSettings() {
    mapSettingsOpen.value = !mapSettingsOpen.value
    layersOpen.value = false
}

function toggleLayers() {
    layersOpen.value = !layersOpen.value
    mapSettingsOpen.value = false
}

function closeMapControls(event: KeyboardEvent) {
    if (mapSettingsOpen.value) {
        mapSettingsOpen.value = false
        settingsToggle.value?.focus()
    } else if (layersOpen.value) {
        layersOpen.value = false
        layersToggle.value?.focus()
    } else {
        return
    }
    event.stopPropagation()
}
const ndviLegendOpen = ref(true)
const poiLegendOpen = ref(false)
const ndviLegendVisible = computed(() => showSatellite.value && satelliteOpacity.value > 0
    && satelliteMode.value === 'ndvi' && !!satelliteLayers.value?.ndvi && !!satelliteLegend.value)
const objectList = ref<HTMLElement | null>(null)
const mapRef = useTemplateRef('mapRef')
const placeButton = ref<HTMLButtonElement | null>(null)
const analyzeButton = ref<HTMLButtonElement | null>(null)
const satelliteScope = ref<'territory' | 'circle'>('territory')
const layerOrder = ref<AnalysisLayer[]>(['objects', 'stations', 'radius', 'satellite'])

const mapPois = computed(() => realMapPois.value.filter(poi => enabledPoiCategories.value.includes(poi.category)))
const tabLabels: Record<AnalysisTab, string> = {
    overview: 'Обзор', objects: 'Объекты', satellite: 'Снимки и NDVI', air: 'Воздух',
}
const tabIcons: Record<AnalysisTab, Component> = {
    overview: LayoutDashboard, objects: MapPin, satellite: Satellite, air: Wind,
}
const categoryIcons: Record<PoiCategory, Component> = {
    grocery: ShoppingBasket, pharmacy: Pill, official_stop: BusFront, park: Trees, school: GraduationCap, kindergarten: Baby,
}
const layerIcons: Record<AnalysisLayer, Component> = {
    objects: MapPin, satellite: Satellite, stations: RadioTower, radius: CircleDashed,
}
function layerLabel(key: AnalysisLayer) {
    if (key === 'objects') return 'Объекты (POI)'
    if (key === 'satellite') return satelliteLayerLabel(mapSatelliteMode.value, satelliteData.value)
    if (key === 'stations') return 'Станции мониторинга'
    return `Радиус анализа (${mapRadius.value} м)`
}
function moveLayer(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= layerOrder.value.length) return
    const next = [...layerOrder.value]
    const [item] = next.splice(index, 1)
    if (!item) return
    next.splice(target, 0, item)
    layerOrder.value = next
}
watch(realMapPois, () => { selectedPoiId.value = null })
watch(analysis.map, value => { if (value) displayedGeometry.value = value }, { flush: 'sync' })
watch(satelliteData, value => { if (value) satelliteCatalog.value = value }, { flush: 'sync' })
watch(place, () => {
    displayedGeometry.value = null; satelliteCatalog.value = null; selectedStationId.value = null
    stationContext.value = null
    pickedHour.value = null
}, { flush: 'sync' })
watch(airData, data => {
    if (data && !explicitHour.value) pickedHour.value = null
    if (data && !historyStation.value) {
        selectedStationId.value = null
        stationContext.value = null
    }
}, { flush: 'sync' })
watch(() => Object.values(analysis.blocks).some(block => block.error?.code === 'ADDRESS_POINT_CHANGED'), changed => {
    if (changed) displayedGeometry.value = null
}, { flush: 'sync' })
watch([place, realDate, hasSelection], syncInput, { deep: true, flush: 'sync' })
watch(showObjects, value => { if (!value) selectedPoiId.value = null })
const mapSatelliteMode = computed<SatelliteMode>(() => satelliteMode.value)
const mapShowObjects = computed(() => showObjects.value)
const mapShowStations = computed(() => showStations.value)
const mapCategoryFilter = computed<PoiCategory | null>(() => activeTab.value === 'objects' && activeCategory.value !== 'all' ? activeCategory.value : null)

function selectTab(tab: AnalysisTab) {
    if (!hasSelection.value) return
    // Tabs change the analytical content only; layer choices belong to the user
    // and survive tab switches until the page is reloaded.
    activeTab.value = tab
}

function openAnalysisTab(key: AnalysisBlockKey) {
    const tab = key === 'poi' ? 'objects' : key
    selectTab(tab)
    void nextTick(() => document.getElementById(`pa-tab-${tab}`)?.focus())
}

function tabKey(event: KeyboardEvent) {
    if (!hasSelection.value) return
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const index = tabOrder.indexOf(activeTab.value)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabOrder.length - 1
        : event.key === 'ArrowLeft' ? (index - 1 + tabOrder.length) % tabOrder.length
            : (index + 1) % tabOrder.length
    const tab = tabOrder[next]!
    selectTab(tab)
    void nextTick(() => document.getElementById(`pa-tab-${tab}`)?.focus())
}

function normalizeRadius() {
    radius.value = nextRadius.value
}

function closeRadius() {
    radiusOpen.value = false
    radiusToggle.value?.focus()
}

function closeSearchMode() {
    searchModeOpen.value = false
    searchModeToggle.value?.focus()
}

function leaveSearchMode(event: FocusEvent) {
    if (!(event.relatedTarget instanceof Node) || !(event.currentTarget as HTMLElement).contains(event.relatedTarget)) {
        searchModeOpen.value = false
    }
}

async function setSearchMode(mode: typeof searchMode.value, submit = false) {
    if (mode === searchMode.value) {
        closeSearchMode()
        return
    }
    searchModeOpen.value = false
    searchMode.value = mode
    await nextTick()
    if (mode === 'local') {
        localSearchRef.value?.focusInput()
    } else {
        geocodingRef.value?.focusInput()
        if (submit) geocodingRef.value?.searchAddress()
    }
}

function selectCategory(category: PoiCategory | 'all') {
    activeCategory.value = category
    selectedPoiId.value = null
}

function togglePoiCategory(category: PoiCategory) {
    const enabled = enabledPoiCategories.value
    enabledPoiCategories.value = enabled.includes(category)
        ? enabled.filter(key => key !== category)
        : categoryOrder.filter(key => key === category || enabled.includes(key))
    activeCategory.value = 'all'
    if (!mapPois.value.some(poi => poi.id === selectedPoiId.value)) selectedPoiId.value = null
}

function scrollToPoi(id: string, focus = false) {
    void nextTick(() => {
        const row = Array.from((objectList.value ?? document.querySelector('.pa-panel__scroll'))?.querySelectorAll<HTMLElement>('[data-poi-id]') ?? [])
            .find(element => element.dataset.poiId === id)
        row?.scrollIntoView({ block: 'nearest' })
        if (focus) row?.querySelector<HTMLElement>('button')?.focus()
    })
}

function selectPoi(id: string) {
    selectedPoiId.value = id
}

function selectPoiFromMap(id: string) {
    const poi = mapPois.value.find(item => item.id === id)
    if (!poi) return
    const changedTab = activeTab.value !== 'objects'
    activeTab.value = 'objects'
    if (activeCategory.value !== 'all') activeCategory.value = poi.category
    selectedPoiId.value = id
    scrollToPoi(id, changedTab)
}

function startPointPick() {
    searchModeOpen.value = false
    radiusOpen.value = false
    mapSettingsOpen.value = false
    layersOpen.value = false
    cancelSelectionCheck()
    localSearchRef.value?.clearDraft()
    geocodingRef.value?.clearDraft()
    pickMode.value = true
    void nextTick(() => mapRef.value?.focusMap())
}

function onMapPoint(point: AnalysisPoint) {
    void validateSelection(point, () => {
        pendingPoint.value = point
        pickMode.value = false
        void nextTick(() => analyzeButton.value?.focus())
    })
    localSearchRef.value?.clearDraft()
    pointReference.cancelTransition()
    geocodingRef.value?.clearDraft(); geocodingPreview.value = null
    pendingPoint.value = null
}

function returnToCity() {
    cancelSelectionCheck()
    mapRef.value?.showCity(cityCenter)
}

function analyzePoint() {
    pointReference.cancelTransition()
    if (!pendingPoint.value) return
    cancelSelectionCheck()
    localSearchRef.value?.clearDraft()
    geocodingRef.value?.clearSelection(); geocodingSelection.value = null
    place.value = { id: null, label: 'Точка на карте', ...pendingPoint.value }
    hasSelection.value = true
    runAnalysis()
    pendingPoint.value = null
    pickMode.value = false
    void nextTick(() => placeButton.value?.focus())
}

function cancelPoint() {
    cancelSelectionCheck()
    pointReference.cancelTransition()
    pendingPoint.value = null
    pickMode.value = false
    void nextTick(() => placeButton.value?.focus())
}

function cancelPick() {
    cancelSelectionCheck()
    pickMode.value = false
    void nextTick(() => placeButton.value?.focus())
}

function formatCoord(value: number) {
    return value.toFixed(4)
}

function selectStation(id: string) {
    const station = airData.value?.stations.find(item => item.id === id)
    if (!station) return
    if (station.crs === 'EPSG:4326') {
        localSearchRef.value?.clearDraft()
        geocodingRef.value?.clearDraft()
    }
    selectedStationId.value = id
    stationContext.value = station.crs === 'EPSG:4326' ? { lon: station.lon, lat: station.lat } : null
    void nextTick(() => document.getElementById('pa-air-station')?.focus())
}

function selectStationFromMap(id: string) {
    selectTab('air')
    selectStation(id)
}

function toggleChartDock() {
    chartDocked.value = !chartDocked.value
    if (!chartDocked.value) selectTab('air')
    // Moving a focused button between DOM containers can drop focus.
    void nextTick(() => {
        const toggle = document.getElementById('pa-air-dock-toggle')
        toggle?.focus({ preventScroll: chartDocked.value })
        if (chartDocked.value && airDockContent.value) {
            const scrollArea = airDockContent.value.querySelector<HTMLElement>('.pa-station-detail__body')
            if (scrollArea) scrollArea.scrollTop = 0
            if (window.matchMedia('(max-width: 820px)').matches) {
                airDockPanel.value?.scrollIntoView({ block: 'nearest' })
            }
        }
    })
}

onMounted(() => {
    document.title = 'Анализ места — PlaceLens'
})
onBeforeUnmount(() => {
    cancelSelectionCheck()
})
</script>

<template>
    <div class="pa-page">
        <a class="pa-skip" href="#pa-panel">К содержанию анализа</a>
        <header class="pa-header">
            <a class="pa-brand" href="/" aria-label="PlaceLens — главная">
                <svg class="pa-brand__mark" viewBox="0 0 32 32" aria-hidden="true">
                    <rect width="32" height="32" rx="9" fill="#245b45" />
                    <path d="M9 10h7a5.5 5.5 0 0 1 0 11h-2.5v4H9V10Z" fill="#eaf2df" />
                    <circle cx="20" cy="14" r="4.5" stroke="#eaf2df" stroke-width="1.8" fill="none" />
                    <path d="m23.5 17.5 3 3" stroke="#eaf2df" stroke-width="1.8" stroke-linecap="round" />
                </svg>
                <span>Place<span>Lens</span></span>
            </a>
        </header>

        <div ref="workspace" class="pa-body" :class="{ 'is-resizing': sidebarDragging }" :style="sidebarStyle">
            <aside id="pa-panel" class="pa-panel" aria-label="Панель анализа места">
                <div class="pa-sidebar-search">
                    <div class="pa-search-fields">
                        <LocalAddressSearch ref="localSearchRef" v-model:query="searchQuery" :enabled="searchMode === 'local'" @selected="acceptLocalAddress"
                            @external-search="setSearchMode('geoapify', true)" />
                        <GeocodingSearch ref="geocodingRef" v-model:query="searchQuery" :enabled="searchMode === 'geoapify'" :point="referencePoint" :selection-error="selectionError"
                            @selected="acceptGeocodingSelection" @retired="retireGeocodingSelection" @authorization-expired="geocodingAuthorizationExpired = $event" @preview="previewGeocoding" @point="onMapPoint" />
                        <div class="pa-search-mode" @focusout="leaveSearchMode"
                            @keydown.esc.stop="closeSearchMode">
                            <button ref="searchModeToggle" class="pa-search-mode__toggle" type="button" aria-label="Режим поиска"
                                :title="searchMode === 'local' ? 'Режим поиска · локальный' : 'Режим поиска · Geoapify'"
                                :class="{ 'is-external': searchMode === 'geoapify' }" :aria-expanded="searchModeOpen"
                                aria-controls="pa-search-mode-options" @click="searchModeOpen = !searchModeOpen">
                                <SlidersHorizontal :size="17" aria-hidden="true" />
                            </button>
                            <div v-show="searchModeOpen" id="pa-search-mode-options" class="pa-search-mode__options" role="group" aria-label="Поиск адреса">
                                <button class="pa-outline" type="button" :aria-pressed="searchMode === 'local'" @click="setSearchMode('local')">Локальный поиск</button>
                                <button class="pa-outline" type="button" :aria-pressed="searchMode === 'geoapify'" @click="setSearchMode('geoapify')">Через интернет (Geoapify)</button>
                            </div>
                        </div>
                    </div>
                    <div class="pa-place-controls">
                        <button ref="placeButton" class="pa-search-point" type="button" :aria-pressed="pickMode"
                            @click="pickMode ? cancelPick() : startPointPick()">
                            <MapPin :size="16" aria-hidden="true" /> Точка на карте
                        </button>
                        <div class="pa-radius" @keydown.esc.stop="closeRadius">
                            <button ref="radiusToggle" class="pa-outline pa-radius__toggle" type="button" :aria-expanded="radiusOpen"
                                aria-controls="pa-radius-options" @click="radiusOpen = !radiusOpen">
                                Радиус {{ nextRadius }} м <ChevronDown :size="14" aria-hidden="true" />
                            </button>
                            <div v-show="radiusOpen" id="pa-radius-options" class="pa-radius__options">
                                <label for="pa-radius-number">Радиус анализа:</label>
                                <input id="pa-radius-number" v-model.number="radius" class="pa-radius__number" type="number" min="200" max="1000" step="50" @change="normalizeRadius">
                                <span class="pa-radius__unit">м</span>
                                <input v-model.number="radius" class="pa-radius__range" type="range" min="200" max="1000" step="50" aria-label="Радиус анализа" @change="normalizeRadius">
                            </div>
                        </div>
                    </div>
                </div>
                <p v-if="pickMode" class="pa-pick-hint" role="status">Выберите точку на карте: клик или Enter в текущем центре. Escape — отмена.</p>
                <div class="pa-api-actions">
                    <section v-if="hasSelection" class="pa-analysis-selection" aria-label="Анализируемое место">
                        <strong>{{ analysisPlaceLabel }}</strong>
                        <span>Радиус анализа {{ mapRadius }} м</span>
                    </section>
                    <p v-else class="pa-note">Выберите адресный объект или точку карты.</p>
                    <div class="pa-api-actions__main">
                        <button class="pa-primary" type="button" :disabled="!analysis.input.value || !!geocodingSelection && geocodingAuthorizationExpired" :aria-describedby="!hasSelection ? 'pa-selection-hint' : undefined" @click="runAnalysis">{{ radiusPending ? `Пересчитать для ${nextRadius} м` : 'Анализировать место' }}</button>
                        <p v-if="radiusPending && displayedGeometry" class="pa-radius-note" role="status">На карте прежний контур · {{ mapRadius }} м</p>
                        <PointAddressReference v-if="referencePoint && !pendingPoint" :candidates="pointCandidates" :status="pointStatus"
                            :transition-pending="transitionPending" :transition-error="transitionError"
                            @analyze="pointReference.analyzeAddress" @retry="pointReference.retry" />
                    </div>
                </div>
                <nav class="pa-tabs" role="tablist" aria-label="Разделы анализа">
                    <button
                        v-for="tab in tabOrder"
                        :id="`pa-tab-${tab}`"
                        :key="tab"
                        class="pa-tab"
                        :class="{ 'is-active': activeTab === tab }"
                        type="button"
                        role="tab"
                        :disabled="!hasSelection"
                        :aria-describedby="!hasSelection ? 'pa-selection-hint' : undefined"
                        :aria-selected="activeTab === tab"
                        :aria-controls="`pa-panel-${tab}`"
                        :tabindex="activeTab === tab ? 0 : -1"
                        @click="selectTab(tab)"
                        @keydown="tabKey"
                    ><component :is="tabIcons[tab]" :size="15" aria-hidden="true" />{{ tabLabels[tab] }}</button>
                </nav>

                <div :id="`pa-panel-${activeTab}`" class="pa-panel__scroll" role="tabpanel" :aria-labelledby="`pa-tab-${activeTab}`">
                    <PlaceAnalysisGuide v-if="hasSelection && (activeTab === 'air' || activeTab === 'satellite')" :key="activeTab" :topic="activeTab" />
                    <div v-if="!hasSelection" id="pa-selection-hint" class="pa-selection-hint">
                        <MapPin :size="28" aria-hidden="true" />
                        <h2>Сначала выберите место</h2>
                        <p>Найдите и выберите адрес в поиске или нажмите «Точка на карте». После выбора станут доступны разделы и анализ места.</p>
                    </div>
                    <PlaceAnalysisResults v-else :tab="activeTab" :blocks="analysis.blocks" :selected-poi="selectedPoiId" :category="activeCategory" :enabled-categories="shownPoiCategories" :available-categories="availablePoiCategories"
                        :satellite-scope="satelliteScope" :applied-radius="appliedRadius" :can-load="!!analysis.input.value" :date="realDate" :satellite-mode="satelliteMode" :satellite-catalog="satelliteCatalog"
                        :selected-station="selectedStationId" :air-hour-rows="hourRows"
                        @load="loadBlock" @open="openAnalysisTab" @poi="selectPoi" @category="selectCategory" @toggle-category="togglePoiCategory"
                        @date="chooseSatelliteDate" @satellite-mode="satelliteMode = $event" @satellite-scope="satelliteScope = $event"
                        @station="selectStation">
                        <template #air-history>
                            <div ref="inlineAirHistory"></div>
                        </template>
                    </PlaceAnalysisResults>
                </div>
            </aside>

            <div v-if="sidebarResizable" class="pa-divider" role="separator" tabindex="0"
                aria-label="Ширина панели анализа" aria-orientation="vertical" aria-controls="pa-panel"
                :aria-valuemin="sidebarBounds.min" :aria-valuemax="sidebarBounds.max" :aria-valuenow="sidebarWidth"
                :aria-valuetext="`${sidebarWidth} пикселей`"
                @pointerdown="sidebar.pointerDown" @pointermove="sidebar.pointerMove" @pointerup="sidebar.pointerEnd"
                @pointercancel="sidebar.pointerEnd" @lostpointercapture="sidebar.pointerEnd" @keydown="sidebar.keydown"></div>

            <div ref="mapWorkspace" class="pa-map-workspace" :class="{ 'is-resizing-dock': airDockDragging }">
            <section class="pa-map-shell" aria-label="Карта анализа">
                <div class="pa-map-toolbar" role="group" aria-label="Управление картой" @keydown.esc="closeMapControls">
                    <button ref="settingsToggle" class="pa-map-settings-toggle" type="button" aria-label="Вид карты"
                        :aria-expanded="mapSettingsOpen" aria-controls="pa-map-settings" @click="toggleMapSettings">
                        <MapIcon :size="17" aria-hidden="true" />
                        <span>Вид карты</span>
                    </button>
                    <div id="pa-map-settings" class="pa-map-settings" :class="{ 'is-open': mapSettingsOpen }">
                        <div class="pa-basemap-control" role="group" aria-label="Подложка карты">
                            <button type="button" :aria-pressed="!mapRef?.basemapMode || mapRef.basemapMode === 'map'"
                                @click="mapRef?.selectBasemap(false)">Карта</button>
                            <button type="button" :disabled="!mapRef?.mapReady" :aria-pressed="!!mapRef?.basemapMode && mapRef.basemapMode !== 'map'"
                                @click="mapRef?.selectBasemap(true)">Спутниковый фон</button>
                        </div>
                        <div class="pa-map-view-control" role="group" aria-label="Режим карты">
                            <button type="button" :aria-pressed="!mapRef?.terrainEnabled" @click="mapRef?.setTerrainMode(false)">2D</button>
                            <button type="button" :disabled="!mapRef?.mapReady" :aria-pressed="mapRef?.terrainEnabled ?? false"
                                @click="mapRef?.setTerrainMode(true)">3D</button>
                        </div>
                        <label class="pa-map-theme">
                            <span>Тема</span>
                            <select v-model="mapTheme" aria-label="Тема подложки карты">
                                <option v-for="item in mapThemes" :key="item.key" :value="item.key">{{ item.label }}</option>
                            </select>
                        </label>
                    </div>
                    <small v-if="mapRef?.basemapMode === 'loading'" class="pa-map-basemap-status" role="status">Загрузка подложки…</small>
                    <small v-else-if="mapRef?.basemapMode === 'satellite'" class="pa-map-basemap-status">
                        Дата съёмки не указана
                    </small>
                    <button ref="layersToggle" class="pa-map-layers-toggle" type="button" aria-label="Слои карты" title="Слои карты"
                        :aria-expanded="layersOpen" aria-controls="pa-layers-body" @click="toggleLayers">
                        <Layers :size="16" aria-hidden="true" />
                        <span>Слои карты</span>
                        <ChevronDown :size="14" aria-hidden="true" />
                    </button>
                    <aside id="pa-layers-body" class="pa-layers" :class="{ 'is-open': layersOpen }" aria-label="Слои карты">
                        <h2 class="pa-layers__title">Слои карты</h2>
                        <div v-for="(key, index) in layerOrder" :key="key" class="pa-layer-item" :data-layer-key="key">
                            <label class="pa-layer-row">
                                <input v-if="key === 'objects'" v-model="showObjects" type="checkbox">
                                <input v-else-if="key === 'satellite'" v-model="showSatellite" type="checkbox">
                                <input v-else-if="key === 'stations'" v-model="showStations" type="checkbox">
                                <input v-else v-model="showRadius" type="checkbox">
                                <component :is="layerIcons[key]" class="pa-layer-icon" :size="15" aria-hidden="true" />
                                <span>{{ layerLabel(key) }}</span>
                            </label>
                            <div class="pa-layer-order" role="group" :aria-label="`Порядок слоя «${layerLabel(key)}»`">
                                <button
                                    type="button"
                                    class="pa-layer-move"
                                    :disabled="index === 0"
                                    :aria-label="`Поднять слой «${layerLabel(key)}»`"
                                    @click="moveLayer(index, -1)"
                                ><ChevronUp :size="13" aria-hidden="true" /></button>
                                <button
                                    type="button"
                                    class="pa-layer-move"
                                    :disabled="index === layerOrder.length - 1"
                                    :aria-label="`Опустить слой «${layerLabel(key)}»`"
                                    @click="moveLayer(index, 1)"
                                ><ChevronDown :size="13" aria-hidden="true" /></button>
                            </div>
                            <label v-if="key === 'satellite' && showSatellite" class="pa-opacity">
                                <span>Непрозрачность:</span>
                                <input v-model.number="satelliteOpacity" type="range" min="0" max="1" step="0.05" aria-label="Непрозрачность спутникового слоя" title="0% — слой невидим, 100% — полностью непрозрачен">
                                <output>{{ Math.round(satelliteOpacity * 100) }}%</output>
                            </label>
                        </div>
                        <label class="pa-layer-row">
                            <input v-model="showServiceBoundary" type="checkbox">
                            <span class="pa-service-boundary-swatch" aria-hidden="true" />
                            <span>Граница территории анализа</span>
                        </label>
                        <div class="pa-layer-row pa-layer-row--static">
                            <input type="checkbox" checked disabled>
                            <MapIcon class="pa-layer-icon" :size="15" aria-hidden="true" />
                            <span>
                                Базовая карта
                                <small v-if="mapRef?.terrainEnabled" class="pa-layer-sub">При приближении видны здания с приблизительными высотами.</small>
                            </span>
                        </div>

                        <section v-if="ndviLegendVisible" class="pa-legend" aria-label="Легенда NDVI">
                            <h3 class="pa-legend__heading">
                                <button class="pa-legend__toggle" type="button" :aria-expanded="ndviLegendOpen"
                                    aria-controls="pa-ndvi-legend-body" @click="ndviLegendOpen = !ndviLegendOpen">
                                    <span>Легенда NDVI</span>
                                    <ChevronDown :size="14" :class="{ 'is-open': ndviLegendOpen }" aria-hidden="true" />
                                </button>
                            </h3>
                            <div v-show="ndviLegendOpen" id="pa-ndvi-legend-body">
                                <div v-for="legendClass in satelliteLegend!.classes" :key="legendClass.label" class="pa-legend__row">
                                    <span class="pa-legend__swatch" :style="{ background: legendClass.color }" aria-hidden="true" />
                                    {{ legendClass.label }}
                                </div>
                                <div class="pa-legend__row">
                                    <span class="pa-legend__swatch pa-legend__swatch--unknown" aria-hidden="true" />
                                    {{ satelliteLegend!.unknown.label }}
                                </div>
                            </div>
                        </section>
                        <div v-if="activeTab === 'air'" class="pa-legend">
                            <strong class="pa-legend__title">Условные обозначения</strong>
                            <div class="pa-legend__row"><RadioTower class="pa-legend__icon" :size="14" aria-hidden="true" /> Станция мониторинга</div>
                            <div class="pa-legend__row"><CircleDashed class="pa-legend__icon" :size="14" aria-hidden="true" /> Радиус анализа ({{ mapRadius }} м)</div>
                        </div>
                        <section v-else-if="activeTab !== 'satellite' && shownPoiCategories.length" class="pa-legend" aria-label="Легенда объектов">
                            <button class="pa-legend__toggle" type="button" :aria-expanded="poiLegendOpen"
                                aria-controls="pa-poi-legend-body" @click="poiLegendOpen = !poiLegendOpen">
                                Категории POI
                                <ChevronDown :size="14" :class="{ 'is-open': poiLegendOpen }" aria-hidden="true" />
                            </button>
                            <div v-show="poiLegendOpen" id="pa-poi-legend-body">
                                <div v-for="category in shownPoiCategories" :key="category" class="pa-legend__row">
                                    <component :is="categoryIcons[category]" class="pa-legend__icon" :size="14" :style="{ color: categoryMeta[category].color }" aria-hidden="true" />
                                    {{ categoryMeta[category].label }}
                                </div>
                            </div>
                        </section>
                    </aside>
                    <div class="pa-map-zoom" role="group" aria-label="Масштаб карты">
                        <button type="button" aria-label="Приблизить карту" :disabled="!mapRef?.canZoomIn" @click="mapRef?.zoomMap(1)">
                            <Plus :size="17" aria-hidden="true" />
                        </button>
                        <button type="button" aria-label="Отдалить карту" :disabled="!mapRef?.canZoomOut" @click="mapRef?.zoomMap(-1)">
                            <Minus :size="17" aria-hidden="true" />
                        </button>
                    </div>
                </div>
                <PlaceAnalysisMap
                    ref="mapRef"
                    :center="mapCenter"

                    :analysis-area="displayedGeometry?.analysis_area ?? null"
                    :show-place-pin="hasSelection"
                    :geometry-stale="geometryStale"
                    :analysis-bounds="displayedGeometry?.analysis_bounds ?? null"
                    :radius="mapRadius"
                    :pois="mapPois"
                    :stations="mapStations"
                    :air-hour-rows="showAirHour ? hourRows : null"
                    :poi-distances-known="true"
                    :tab="activeTab"
                    :show-objects="mapShowObjects"
                    :show-satellite="showSatellite"
                    :show-stations="mapShowStations"
                    :show-radius="showRadius"
                    :show-service-boundary="showServiceBoundary"
                    :layer-order="layerOrder"
                    :satellite-mode="mapSatelliteMode"
                    :satellite-scope="satelliteScope"
                    :satellite-opacity="satelliteOpacity"
                    :satellite-layers="satelliteLayers"
                    :category-filter="mapCategoryFilter"
                    :address-preview="pickMode || searchMode !== 'local' ? null : localSearchRef?.preview"
                    :selected-poi="selectedPoiId"
                    :selected-station="selectedStationId"
                    :station-context="stationContext"
                    :pending-point="geocodingPreview ?? pendingPoint"
                    :pending-draggable="!!geocodingPreview"
                    :pending-street="geocodingStreetPreview"
                    :pick-mode="pickMode"
                    :checking-selection="checkingSelection"
                    @select-point="onMapPoint"
                    @highlight-address="(id, source) => localSearchRef?.highlightFromMap(id, source)"
                    @select-address="localSearchRef?.choose($event)"
                    @cancel-pick="cancelPick"
                    @select-poi="selectPoiFromMap"
                    @select-station="selectStationFromMap"
                    @retry-satellite="loadBlock('satellite')"
                >
                    <template v-if="checkingSelection || selectionIssue" #selection>
                        <p v-if="checkingSelection" class="pa-map-alert" role="status">Проверяем границу Красноярска…</p>
                        <p v-else class="pa-map-alert" role="alert">
                            <TriangleAlert :size="16" aria-hidden="true" />
                            <span v-if="selectionIssue === 'outside'">Точку для анализа можно выбрать только в пределах Красноярска.</span>
                            <span v-else>Не удалось проверить границу Красноярска. Выберите точку ещё раз.</span>
                            <button v-if="selectionIssue === 'outside'" type="button" class="pa-outline" @click="returnToCity">Вернуться к Красноярску</button>
                        </p>
                    </template>
                    <template v-if="showAirHour" #air-hour>
                        <section class="pa-air-map-hour" :aria-label="explicitHour ? 'Выбранный час PM2,5' : 'Последний час PM2,5'">
                            <div class="pa-air-map-hour__heading">
                                <div>
                                    <strong>PM2,5, мкг/м³</strong>
                                    <time v-if="selectedHour" :datetime="selectedHour.replace(' ', 'T')">{{ airHourLabel(selectedHour) }}</time>
                                </div>
                                <button v-if="explicitHour" type="button" class="pa-icon-button"
                                    :aria-label="defaultHour ? 'Вернуться к последнему часу' : 'Снять выбор часа'" @click="clearPickedHour">
                                    <X :size="15" aria-hidden="true" />
                                </button>
                            </div>
                            <div role="status">
                                <span v-if="!selectedHour">В выпуске нет числовых наблюдений.</span>
                                <span v-else-if="hourState.phase === 'loading'">Загрузка значений за час…</span>
                                <span v-else-if="hourState.phase === 'snapshot-changed'">Выпуск изменился. Нажмите «Обновить» у списка станций.</span>
                                <span v-else-if="hourState.phase === 'error'">Не удалось загрузить значения за час.</span>
                            </div>
                            <button v-if="selectedHour && hourState.phase === 'error'" class="pa-outline" type="button" @click="loadHour">Повторить</button>
                        </section>
                    </template>
                </PlaceAnalysisMap>

                <div v-if="pendingPoint" class="pa-point-card" role="dialog" aria-label="Выбранная точка" @keydown.esc="cancelPoint">
                    <div class="pa-point-card__head">
                        <strong>Точка на карте</strong>
                        <button type="button" class="pa-icon-button" aria-label="Закрыть карточку точки" @click="cancelPoint"><X :size="15" aria-hidden="true" /></button>
                    </div>
                    <p>Координаты: {{ formatCoord(pendingPoint.lat) }}, {{ formatCoord(pendingPoint.lon) }}</p>
                    <PointAddressReference :candidates="pointCandidates" :status="pointStatus" :transition-pending="transitionPending"
                        :transition-error="transitionError" @analyze="pointReference.analyzeAddress">
                        <template #point>
                            <button ref="analyzeButton" class="pa-primary" type="button" @click="analyzePoint">Анализировать точку</button>
                        </template>
                    </PointAddressReference>
                </div>

                <div id="pa-search-attribution"></div>
            </section>
                <div v-show="chartDocked && historyStation" ref="airDockPanel" class="pa-air-dock-panel"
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
            <PlaceAnalysisAir v-model:range="airRange" :station="historyStation" :state="historyState" :docked="chartDocked"
                :selected-hour="selectedHour" @hour="pickedHour = $event"
                @retry="loadHistory" @toggle-dock="toggleChartDock" />
        </Teleport>
    </div>
</template>
