<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch, type Component } from 'vue'
import {
    BusFront, Camera, ChevronDown, ChevronRight, ChevronUp, CircleDashed, Layers, LayoutDashboard,
    Leaf, Map as MapIcon, MapPin, Minus, Move, Pill, Plus, RadioTower, RotateCw, Satellite, Search, Settings, SlidersHorizontal,
    ShoppingBasket, Trees, TriangleAlert, Wind, X, Baby, GraduationCap,
} from '@lucide/vue'
import { useMapTheme } from '@/composables/useMapTheme'
import { useSiteTheme } from '@/composables/useSiteTheme'
import { mapThemes, type MapTheme } from '@/utils/mapTheme'
import PlaceAnalysisMap from '@/components/place-analysis/PlaceAnalysisMap.vue'
import { categoryMeta, categoryOrder, poiName, type AnalysisLayer, type AnalysisTab, type PlaceSelection, type AnalysisPoint, type PoiCategory, type SatelliteMode } from '@/place-analysis'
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
import PlaceAnalysisWind from '@/components/place-analysis/PlaceAnalysisWind.vue'
import { useAirSnapshotRequest } from '@/composables/useAirSnapshotRequest'
import { useMapWind } from '@/composables/useMapWind'
import type { StationLink } from '@/api/weather'
import { checkPlaceServiceArea, fetchAirDailyHistory, fetchAirSnapshotHour, fetchAirStationHistory, type SelectionPreview } from '@/api/placeAnalysis'
import { ApiRequestError, requestWithinBudget } from '@/api/errors'
import { airHourLabel } from '@/utils/airObservation'
import { useAirDockHeight } from '@/composables/useAirDockHeight'
import { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import { usePlaceComparison, type ComparisonSide } from '@/composables/usePlaceComparison'
import PlaceComparisonPanel from '@/components/place-analysis/PlaceComparisonPanel.vue'
import { placeComparisonSummary, placeComparisonDifferences } from '@/utils/placeComparisonSummary'
import { useSidebarWidth } from '@/composables/useSidebarWidth'
import { useAnalysisSheet } from '@/composables/useAnalysisSheet'
import type {
    AnalysisBlockKey, AnalysisPoi, PlaceAnalysisInput, PlaceAnalysisResponse, SatelliteData, SatelliteRasterSource,
} from '@/types/placeAnalysis'
import { satelliteLayerLabel } from '@/utils/satellite'
import { compareRadii } from '@/utils/radiusComparison'
import { windReading } from '@/utils/wind'
import '../../css/place-analysis.css'

const searchMode = ref<'local' | 'geoapify'>('local')
const searchQuery = ref('')
const searchModeOpen = ref(false)
const searchModeToggle = useTemplateRef<HTMLButtonElement>('searchModeToggle')
function analysisPreference(key: string, fallback: boolean) {
    const value = ref(fallback)
    try {
        const stored = window.localStorage.getItem(key)
        if (stored === 'true' || stored === 'false') value.value = stored === 'true'
    } catch { /* Storage may be blocked. */ }
    watch(value, enabled => {
        try { window.localStorage.setItem(key, String(enabled)) } catch { /* Keep the preference for this page. */ }
    }, { flush: 'sync' })
    return value
}

const vegetationEnabled = analysisPreference('placelens:vegetation:v1', false)
const radiusComparisonEnabled = analysisPreference('placelens:radius-comparison:v1', false)
const placeSummaryEnabled = analysisPreference('placelens:place-summary:v1', true)
const analysis = usePlaceAnalysis({ satelliteEnabled: vegetationEnabled.value })
const comparison = usePlaceComparison()
const { open: comparing, active: comparisonSide, second: secondPlace } = comparison
const secondSearch = useTemplateRef<InstanceType<typeof LocalAddressSearch>>('secondSearch')
const compareButton = useTemplateRef<HTMLButtonElement>('compareButton')
const secondQuery = ref('')
const searchingSecond = ref(false)
const pickingSecond = ref(false)
const showingSecond = computed(() => comparing.value && comparisonSide.value === 'b' && !!secondPlace.value)
const sheet = useAnalysisSheet()
const { mobile, position: sheetPosition, dragHeight: sheetDragHeight } = sheet
const settingsOpen = ref(false)
const settingsButton = useTemplateRef<HTMLButtonElement>('preferencesButton')
const vegetationToggle = useTemplateRef<HTMLInputElement>('vegetationToggle')
const satelliteNeedsRadius = ref(false)

function openVegetationSettings() {
    settingsOpen.value = true
    void nextTick(() => vegetationToggle.value?.focus())
}

function closePreferences() {
    settingsOpen.value = false
    settingsButton.value?.focus()
}

function setVegetationEnabled(enabled: boolean) {
    vegetationEnabled.value = enabled
    analysis.setSatelliteEnabled(enabled)
    comparison.state.setSatelliteEnabled(enabled)
    if (enabled && secondPlace.value) comparison.retry('satellite')
    satelliteNeedsRadius.value = false
    if (enabled) {
        showSatellite.value = true
        loadBlock('satellite')
    } else {
        satelliteCatalog.value = null
        realDate.value = ''
        if (activeTab.value === 'satellite') activeTab.value = 'overview'
    }
}
const hasSelection = ref(false)
const displayedGeometry = shallowRef<PlaceAnalysisResponse | null>(null)
const geometryStale = computed(() => !!displayedGeometry.value && (displayedGeometry.value.radius_m !== appliedRadius.value || !analysis.map.value))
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
        const changedRadius = appliedRadius.value !== nextRadius.value && !pendingPoint.value
        if (changedRadius) applyRadius()
        else syncInput()
        for (const key of retry) {
            if (key === 'poi' && changedRadius || key === 'satellite' && satelliteNeedsRadius.value) continue
            loadBlock(key)
        }
        return
    }
    place.value = { id: value.selection_id, label: value.place.label, ...value.place.point }
    hasSelection.value = true; clearPointDraft()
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
const satelliteStaleRadius = computed(() => {
    const response = analysis.blocks.satellite.response
    return response && response.radius_m !== appliedRadius.value ? response.radius_m : null
})
const satelliteLayers = computed<Partial<Record<'true-color' | 'ndvi', SatelliteRasterSource>> | null>(() =>
    vegetationEnabled.value && satelliteStaleRadius.value === null && !satelliteNeedsRadius.value
        && displayedGeometry.value?.radius_m === appliedRadius.value ? satelliteSelected.value?.layers ?? null : null)
const satelliteCatalogData = computed(() => satelliteData.value ?? satelliteCatalog.value)
const satelliteLegend = computed(() => satelliteCatalogData.value?.legend ?? null)
const mapCenter = computed(() => displayedGeometry.value ? displayedGeometry.value.place.point : place.value)
function mapPoiItem(poi: AnalysisPoi) {
    return {
        id: poi.id, category: poi.category, name: poiName(poi), ...poi.point,
        distance_m: poi.distance_m, geometry: poi.geometry,
    }
}
const realMapPois = computed(() => realPoi.value?.status === 'READY' ? realPoi.value.data.items.map(mapPoiItem) : [])
const secondInput = comparison.state.input
const secondMap = comparison.state.map
const secondSatellite = comparison.satellite
const activeSatelliteData = computed(() => showingSecond.value ? secondSatellite.value : satelliteData.value)
const activeSatelliteLegend = computed(() => showingSecond.value ? secondSatellite.value?.legend ?? null : satelliteLegend.value)
const currentMapRadius = computed(() => showingSecond.value ? secondInput.value?.radius_m ?? mapRadius.value : mapRadius.value)
const activeSatelliteLayers = computed(() => showingSecond.value
    ? secondMap.value && comparison.state.blocks.satellite.response?.radius_m === secondInput.value?.radius_m
        ? secondSatellite.value?.selected.layers ?? null : null
    : satelliteLayers.value)
const secondStation = comparison.station
const secondPoiBlock = computed(() => comparison.state.blocks.poi.response?.blocks.poi)
const secondMapPoi = computed(() => secondPoiBlock.value?.status === 'READY'
    ? secondPoiBlock.value.data.items.filter(poi => !hiddenMapCategories.value.includes(poi.category)).map(mapPoiItem) : [])
const secondMapStations = computed(() => comparison.air.value?.stations.flatMap(station =>
    station.crs === 'EPSG:4326' ? [{ id: station.id, name: station.name, lon: station.lon, lat: station.lat }] : []) ?? [])
const secondReadings = computed(() => new Map(comparison.air.value?.stations.flatMap(station =>
    station.latest ? [[station.id, station.latest] as const] : []) ?? []))
const noPoiNumbers = new Map<string, number>()
const secondPoi = ref<string | null>(null)
const secondHighlight = ref<string | null>(null)
const secondDates = computed(() => comparison.satelliteCatalog.value?.available_dates.map(item => item.date) ?? [])
const comparableDate = computed(() => satelliteSelected.value?.status === 'READY' &&
    satelliteStaleRadius.value === null && !satelliteNeedsRadius.value ? satelliteSelected.value.date : null)
const firstSummary = computed(() => placeComparisonSummary(analysis.blocks, appliedRadius.value,
    historyStation.value ?? nearestMappedStation.value ?? null))
const secondSummary = computed(() => secondInput.value
    ? placeComparisonSummary(comparison.state.blocks, secondInput.value.radius_m, secondStation.value) : null)
const comparisonDifferences = computed(() => secondInput.value && secondSummary.value
    ? placeComparisonDifferences(firstSummary.value, secondSummary.value, appliedRadius.value, secondInput.value.radius_m) : [])
const secondRetryable = computed(() => (['poi', 'satellite', 'air'] as const).filter(key =>
    (key !== 'satellite' || vegetationEnabled.value) && ['error', 'unavailable'].includes(comparison.state.blocks[key].phase)))

function focusComparison() {
    void nextTick(() => document.getElementById('pa-comparison-title')?.focus())
}
function openComparison() {
    comparing.value = true
    comparisonSide.value = 'a'
    sheet.open()
    focusComparison()
}
function closeComparison(restoreFocus = true) {
    if (pickingSecond.value || searchingSecond.value) cancelSecondSelection(false)
    comparing.value = false
    comparisonSide.value = 'a'
    if (restoreFocus) void nextTick(() => compareButton.value?.focus())
}
function setComparisonSide(side: ComparisonSide) {
    comparisonSide.value = side
    if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
    void nextTick(() => mapRef.value?.fitContext())
}
function startSecondAddress() {
    cancelSecondSelection(false)
    searchingSecond.value = true
    secondQuery.value = ''
    void nextTick(() => secondSearch.value?.focusInput())
}
function startSecondPoint() {
    cancelSecondSelection(false)
    pickingSecond.value = true
    enterPointMode('pick')
}
function cancelSecondSelection(restoreFocus = true) {
    cancelSelectionCheck()
    if (pickingSecond.value) {
        pointReference.cancelTransition()
        clearPointDraft()
        sheet.endPicking()
    }
    pickingSecond.value = searchingSecond.value = false
    secondSearch.value?.clearDraft()
    secondQuery.value = ''
    if (restoreFocus) focusComparison()
}
function acceptSecond(input: PlaceAnalysisInput['place'], point: AnalysisPoint, label: string) {
    const previous = secondInput.value
    const radius = previous?.radius_m ?? appliedRadius.value
    const date = previous ? previous.date : comparableDate.value
    cancelSecondSelection(false)
    secondPoi.value = secondHighlight.value = null
    comparison.state.setSatelliteEnabled(vegetationEnabled.value)
    void comparison.choose({ input, point, label }, { radius, date })
    sheet.open()
    focusComparison()
}
function acceptSecondAddress(address: AnalysisAddress) {
    if (!comparing.value || !(searchingSecond.value || pickingSecond.value)) return
    void validateSelection(address.object, () => {
        if (searchingSecond.value || pickingSecond.value) acceptSecond({ kind: 'address', address_id: address.id }, address.object, localAddressLabel(address.label, address.display))
    })
}
function changeComparisonRadius(side: ComparisonSide, value: number) {
    if (side === 'b') return comparison.editRadius(value)
    if (!Number.isFinite(value)) return
    const previous = appliedRadius.value
    radius.value = value
    commitRadius()
    if (vegetationEnabled.value && appliedRadius.value !== previous) loadBlock('satellite')
}
function changeComparisonDate(side: ComparisonSide, date: string) {
    if (side === 'b') comparison.editDate(date)
    else chooseSatelliteDate(date)
}
function selectComparisonMapPoi(id: string) {
    if (!showingSecond.value) return selectPoiFromMap(id)
    secondPoi.value = id
    mapRef.value?.centerPoi(id)
}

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
    if (placeMenuOpen.value) void nextTick(focusPlaceControl)
    placeMenuOpen.value = false
    normalizeRadius()
    satelliteNeedsRadius.value = false
    appliedRadius.value = nextRadius.value
    stationContext.value = null
    sheet.open()
    syncInput(); void analysis.loadAll()
    void nextTick(() => mapRef.value?.fitContext())
}
function loadBlock(key: AnalysisBlockKey) {
    syncInput()
    void analysis.load(key, { preserveResponse: key === 'air' ? !!airData.value : key === 'satellite' && satelliteStaleRadius.value !== null })
}
function chooseSatelliteDate(value: string) {
    if (value !== '' && !/^\d{4}-\d{2}-\d{2}$/.test(value)) return
    if (realDate.value === value || satelliteNeedsRadius.value || satelliteStaleRadius.value !== null) return
    // The watcher on realDate updates the request synchronously; only satellite is invalidated/loaded.
    realDate.value = value
    if (analysis.input.value) void analysis.load('satellite')
}


const tabOrder = computed<AnalysisTab[]>(() => vegetationEnabled.value ? ['overview', 'objects', 'satellite', 'air'] : ['overview', 'objects', 'air'])
const activeTab = ref<AnalysisTab>('overview')
const cityCenter = { lon: 92.85, lat: 56.01 }
const place = ref<PlaceSelection>({ id: null, label: 'Выберите место', ...cityCenter })
const selectedAddressLabel = ref('')
const radius = ref<number | string>(500)
const radiusOpen = ref(false)
const radiusToggle = useTemplateRef<HTMLButtonElement>('radiusToggle')
const appliedRadius = ref(500)
const nextRadius = computed(() => {
    const value = Number(radius.value)
    return radius.value !== '' && Number.isFinite(value) ? Math.min(1000, Math.max(200, Math.round(value))) : appliedRadius.value
})
const draftAnalysisRadius = computed(() => pickingSecond.value ? secondInput.value?.radius_m ?? appliedRadius.value : nextRadius.value)
const mapRadius = computed(() => displayedGeometry.value?.radius_m ?? appliedRadius.value)
const analysisPlaceLabel = computed(() => {
    const address = geocodingSelection.value?.place.address
    if (address) return geocodingAddressLabel(address.components, address.precision.level)
    return place.value.id ? selectedAddressLabel.value : place.value.label
})
const pendingPoint = ref<AnalysisPoint | null>(null)
const pickMode = ref(false)
const moveMode = ref(false)
const replacingSelection = computed(() => hasSelection.value && !!(pickMode.value || pendingPoint.value || moveMode.value))
const draftPreview = shallowRef<SelectionPreview | null>(null)
const movingPoint = computed<AnalysisPoint | null>(() => moveMode.value ? { lon: place.value.lon, lat: place.value.lat } : null)
const hasFreePoint = computed(() => hasSelection.value && !place.value.id)
const analysisLoading = computed(() => Object.values(analysis.blocks).some(block => block.phase === 'loading'))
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
watch([searchMode, searchQuery], () => {
    cancelSelectionCheck()
    if (moveMode.value) clearPointDraft()
    else if (pendingPoint.value) mapRef.value?.restorePendingPoint()
}, { flush: 'sync' })
watch(secondQuery, () => {
    if (searchingSecond.value) cancelSelectionCheck()
}, { flush: 'sync' })

async function validateSelection(point: AnalysisPoint, select: (preview: SelectionPreview | null) => void,
    { previewRadius, reject }: { previewRadius?: number; reject?: () => void } = {}) {
    cancelSelectionCheck()
    const controller = new AbortController()
    selectionRequest = controller
    checkingSelection.value = true
    try {
        const preview = await requestWithinBudget(controller, 8000, signal => checkPlaceServiceArea(point, signal, previewRadius))
        if (selectionRequest === controller) select(preview)
    } catch (error) {
        if (selectionRequest !== controller) return
        selectionIssue.value = error instanceof ApiRequestError && error.code === 'OUTSIDE_SERVICE_AREA' ? 'outside' : 'unavailable'
        reject?.()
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
        hasSelection.value = true; clearPointDraft()
        runAnalysis()
    })
}
const pointReference = useAnalysisPointAddress(referencePoint, address =>
    pickingSecond.value ? acceptSecondAddress(address) : acceptLocalAddress(address))
const { candidates: pointCandidates, status: pointStatus, transitionPending, transitionError } = pointReference
const activeCategory = ref<PoiCategory | 'all'>('all')
const enabledPoiCategories = ref<PoiCategory[]>([...categoryOrder])
function poiCategories(block: PlaceAnalysisResponse['blocks']['poi']) {
    return categoryOrder.filter(category =>
        !['school', 'kindergarten'].includes(category) || block?.coverage?.by_category?.[category] !== undefined)
}
const availablePoiCategories = computed(() => poiCategories(realPoi.value))
const shownPoiCategories = computed(() => availablePoiCategories.value.filter(category => enabledPoiCategories.value.includes(category)))
const selectedPoiId = ref<string | null>(null)
const pointerPoi = ref<string | null>(null)
const focusedPoi = ref<string | null>(null)
const highlightedPoi = computed(() => pointerPoi.value ?? focusedPoi.value)
const listedPois = computed(() => realPoi.value?.status === 'READY'
    ? realPoi.value.data.items.filter(poi => shownPoiCategories.value.includes(poi.category)
        && (activeCategory.value === 'all' || poi.category === activeCategory.value)) : [])
const poiNumbers = computed(() => new Map(activeTab.value === 'objects'
    ? listedPois.value.map((poi, index) => [poi.id, index + 1]) : []))
const selectedStationId = ref<string | null>(null)
const stationContext = shallowRef<AnalysisPoint | null>(null)
const nearestMappedStation = computed(() => airData.value?.stations
    .filter(station => station.crs === 'EPSG:4326' && station.distance_m !== null)
    .sort((a, b) => (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity))[0])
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
function clearPickedHour(focusMap = false) {
    pickedHour.value = null
    if (focusMap) mapRef.value?.focusMap()
}
const chartDocked = ref(false)
const airRange = ref<'recent' | 'archive' | 'daily'>('recent')
const { state: dailyAirState, load: loadDailyAir } = useAirSnapshotRequest(
    airSnapshotVersion,
    computed(() => airRange.value === 'daily' ? historyStation.value?.id ?? null : null),
    (snapshot_version, station_id, signal) => fetchAirDailyHistory({ snapshot_version, station_id }, signal),
)
const inlineAirHistory = useTemplateRef('inlineAirHistory')
const airDockContent = useTemplateRef('airDockContent')
const desktopChartDocked = computed(() => chartDocked.value && !mobile.value)
const chartTarget = computed(() => desktopChartDocked.value ? '#pa-air-dock' : inlineAirHistory.value)
const workspace = ref<HTMLElement | null>(null)
const mapWorkspace = useTemplateRef<HTMLElement>('mapWorkspace')
const airDock = useAirDockHeight(mapWorkspace)
const { height: airDockHeight, min: airDockMin, max: airDockMax, dragging: airDockDragging } = airDock
const sidebar = useSidebarWidth(workspace, 'analysis')
const { enabled: sidebarResizable, width: sidebarWidth, bounds: sidebarBounds, style: sidebarStyle, dragging: sidebarDragging } = sidebar
const satelliteMode = ref<SatelliteMode>('ndvi')
const satelliteOpacity = ref(0.7)
const hiddenMapCategories = ref<PoiCategory[]>([])
const availableMapCategories = computed(() => showingSecond.value ? poiCategories(secondPoiBlock.value) : availablePoiCategories.value)
const visibleMapCategories = computed(() => availableMapCategories.value.filter(category => !hiddenMapCategories.value.includes(category)))
const allMapCategoriesVisible = computed(() => visibleMapCategories.value.length === availableMapCategories.value.length)
const someMapCategoriesVisible = computed(() => visibleMapCategories.value.length > 0)

function setMapCategories(visible: boolean) {
    hiddenMapCategories.value = visible ? [] : [...categoryOrder]
}
const showSatellite = ref(true)
const showStations = ref(true)
const showWind = ref(false)
const windEnabled = computed(() => showWind.value && activeTab.value === 'air')
const windMapVisible = computed(() => windEnabled.value && !pickMode.value && !pendingPoint.value
    && !moveMode.value && !geocodingPreview.value)
const windStationLine = computed<StationLink | null>(previous => {
    const station = historyStation.value
    if (!windMapVisible.value || !showStations.value || !hasSelection.value || station?.crs !== 'EPSG:4326') return null
    const { lon, lat } = mapCenter.value
    if (previous && previous.place.lon === lon && previous.place.lat === lat
        && previous.station.lon === station.lon && previous.station.lat === station.lat) return previous
    return { place: { lon, lat }, station: { lon: station.lon, lat: station.lat } }
})
const { roseOpen, current, rose, stationSide } = useMapWind(windEnabled, windStationLine)
const { state: currentWind, retry: retryCurrentWind } = current
const { state: windRose, retry: retryWindRose } = rose
const windArrow = computed(() => {
    if (!windMapVisible.value || currentWind.value.phase !== 'ready') return null
    const { reference, wind_direction_deg: direction } = currentWind.value.data
    return direction === null ? null : { reference, direction, label: windReading(currentWind.value.data) }
})
const mobileWindLabel = computed(() => currentWind.value.phase === 'ready' && currentWind.value.data.wind_speed_m_s !== null
    ? `Ветер · ${windReading(currentWind.value.data)}` : 'Ветер')
function focusWindSummary() {
    if (mobile.value) sheetPosition.value = 'full'
    void nextTick(() => document.getElementById('pa-wind-summary')?.focus())
}
const showAirHour = computed(() => showStations.value
    && !pickMode.value && !moveMode.value && !pendingPoint.value && !geocodingPreview.value
    && !!mapRef.value?.visibleStationIds.length
    && (selectedHour.value !== null || airData.value?.last_numeric_observed_at_raw === null))
const stationToShow = computed(() => {
    const view = mapRef.value
    if (!showStations.value || !view?.mapReady || pickMode.value || moveMode.value || pendingPoint.value || geocodingPreview.value) return null
    if (stationContext.value && selectedStationId.value && !view.visibleStationIds.includes(selectedStationId.value)) {
        return { point: stationContext.value, label: 'Показать станцию' }
    }
    const nearest = nearestMappedStation.value
    if (activeTab.value === 'air' && displayedGeometry.value && !view.visibleStationIds.length && nearest?.crs === 'EPSG:4326') {
        return { point: { lon: nearest.lon, lat: nearest.lat }, label: 'Показать ближайшую станцию' }
    }
    return null
})
const showRadius = ref(true)
const showServiceBoundary = ref(true)
const mapMenu = ref<'layers' | 'view' | null>(null)
const mapCategoriesOpen = ref(true)
const layerOrderOpen = ref(false)
const layersToggle = useTemplateRef<HTMLButtonElement>('layersToggle')
const mapViewToggle = useTemplateRef<HTMLButtonElement>('mapViewToggle')
const { siteTheme, colorScheme } = useSiteTheme()
const { theme: resolvedMapTheme, selectedTheme: selectedMapTheme, setTheme: setMapTheme } = useMapTheme(colorScheme)
const mapTheme = computed<MapTheme | ''>({
    get: () => selectedMapTheme.value ?? '',
    set: value => setMapTheme(value || null),
})

function closeMapControls(event: KeyboardEvent) {
    if (!mapMenu.value) return
    const toggle = mapMenu.value === 'layers' ? layersToggle.value : mapViewToggle.value
    mapMenu.value = null
    toggle?.focus()
    event.stopPropagation()
}

const ndviLegendOpen = ref(true)
const ndviLegendVisible = computed(() => showSatellite.value && satelliteOpacity.value > 0
    && satelliteMode.value === 'ndvi' && !!activeSatelliteLayers.value?.ndvi && !!activeSatelliteLegend.value)
const resultsPanel = useTemplateRef<HTMLElement>('resultsPanel')
const mapRef = useTemplateRef<InstanceType<typeof PlaceAnalysisMap>>('mapRef')
const mapWindCard = useTemplateRef<InstanceType<typeof PlaceAnalysisWind>>('mapWindCard')
watch(mapWindCard, (card, _previous, cleanup) => {
    if (!card) return
    const observer = new ResizeObserver(() => mapRef.value?.keepStationClearOfWind())
    observer.observe(card.$el)
    cleanup(() => observer.disconnect())
}, { flush: 'post' })
const sheetPanel = useTemplateRef<HTMLElement>('sheetPanel')
const sheetHandle = useTemplateRef<HTMLButtonElement>('sheetHandle')
const pointCard = useTemplateRef<HTMLElement>('pointCard')
const moveHint = useTemplateRef<HTMLElement>('moveHint')
const sheetHidden = computed(() => mobile.value && !!(pickMode.value || moveMode.value || pendingPoint.value))
const showPointReference = computed(() => hasFreePoint.value
    && (pointCandidates.value.length > 0 || pointStatus.value === 'loading' || pointStatus.value === 'error'))
const sheetClosed = computed(() => mobile.value && sheetPosition.value === 'collapsed')
const sheetLabels = { collapsed: 'свёрнута', half: 'наполовину открыта', full: 'открыта полностью' }
const sheetAction = computed(() => sheetPosition.value === 'full' ? 'Свернуть'
    : sheetPosition.value === 'half' ? 'Развернуть' : hasSelection.value ? 'Показать результаты' : 'Выберите место')
const sheetInset = ref(0)
const mapOverlay = computed(() => pointCard.value ?? moveHint.value ?? (sheetHidden.value ? null : sheetPanel.value))

function mapBottomInset() {
    return mobile.value ? mapOverlay.value?.offsetHeight ?? 0 : 0
}

watch([mobile, mapOverlay], ([isMobile, element], _, onCleanup) => {
    sheetInset.value = mapBottomInset()
    if (!isMobile || !element) return
    const observer = new ResizeObserver(() => {
        const height = mapBottomInset()
        if (element === pointCard.value && height > sheetInset.value) mapRef.value?.fitDraftArea()
        sheetInset.value = height
    })
    observer.observe(element)
    onCleanup(() => observer.disconnect())
}, { flush: 'post' })

function skipToResults(event: MouseEvent) {
    if (!mobile.value) return
    event.preventDefault()
    if (sheetHidden.value) {
        mapRef.value?.focusMap()
        return
    }
    sheet.open()
    void nextTick(() => sheetHandle.value?.focus({ preventScroll: true }))
}

function collapseSheet(event: KeyboardEvent) {
    if (!mobile.value || event.defaultPrevented || sheetClosed.value || sheetHidden.value) return
    sheetPosition.value = 'collapsed'
    sheetHandle.value?.focus({ preventScroll: true })
}
const placeButton = ref<HTMLButtonElement | null>(null)
const confirmPointButton = useTemplateRef<HTMLButtonElement>('confirmPointButton')
const sheetPlaceButton = useTemplateRef<HTMLButtonElement>('sheetPlaceButton')
const placeMenu = useTemplateRef<HTMLElement>('placeMenu')
const placeMenuOpen = ref(false)
let placeMenuFromSheet = false

function focusPlaceControl() {
    const origin = placeMenuFromSheet && mobile.value && !sheetClosed.value && !sheetHidden.value
        ? sheetPlaceButton.value : placeButton.value
    origin?.focus({ preventScroll: true })
}

function closePlaceMenu() {
    placeMenuOpen.value = false
    focusPlaceControl()
}

function leavePlaceMenu(event: FocusEvent) {
    const target = event.relatedTarget
    if (!target && transitionPending.value) return
    if (target === placeButton.value || target === sheetPlaceButton.value) return
    if (!(target instanceof Node) || !placeMenu.value?.contains(target)) {
        placeMenuOpen.value = false
    }
}

function togglePlaceMenu(fromSheet = false) {
    if (placeMenuOpen.value) {
        closePlaceMenu()
        return
    }
    placeMenuFromSheet = fromSheet
    radiusOpen.value = false
    settingsOpen.value = false
    placeMenuOpen.value = true
    void nextTick(() => placeMenu.value?.focus({ preventScroll: true }))
}

function activatePlaceControl() {
    if (pickMode.value || moveMode.value) cancelPoint()
    else if (hasSelection.value) togglePlaceMenu()
    else enterPointMode('pick')
}
const satelliteScope = ref<'territory' | 'circle'>('territory')
const layerOrder = ref<AnalysisLayer[]>(['objects', 'stations', 'radius', 'satellite'])
const visibleLayerOrder = computed(() => layerOrder.value.filter(layer => layer !== 'satellite' || vegetationEnabled.value))

const mapPois = computed(() => realMapPois.value.filter(poi =>
    enabledPoiCategories.value.includes(poi.category) && !hiddenMapCategories.value.includes(poi.category)))
const tabLabels: Record<AnalysisTab, string> = {
    overview: 'Обзор', objects: 'Что рядом', satellite: 'Растительность', air: 'Воздух',
}
const tabIcons: Record<AnalysisTab, Component> = {
    overview: LayoutDashboard, objects: MapPin, satellite: Leaf, air: Wind,
}
const categoryIcons: Record<PoiCategory, Component> = {
    grocery: ShoppingBasket, pharmacy: Pill, official_stop: BusFront, park: Trees, school: GraduationCap, kindergarten: Baby,
}
const layerIcons: Record<AnalysisLayer, Component> = {
    objects: MapPin, satellite: Satellite, stations: RadioTower, radius: CircleDashed,
}
function layerLabel(key: AnalysisLayer) {
    if (key === 'objects') return 'Объекты рядом'
    if (key === 'satellite') return !showingSecond.value && satelliteNeedsRadius.value ? 'Растительность · ждёт пересчёта'
        : satelliteLayerLabel(mapSatelliteMode.value, activeSatelliteData.value)
    if (key === 'stations') return 'Станции воздуха'
    return `Радиус анализа (${currentMapRadius.value} м)`
}
function moveLayer(index: number, direction: -1 | 1) {
    const order = visibleLayerOrder.value
    const target = index + direction
    if (target < 0 || target >= order.length) return
    const next = [...order]
    const [item] = next.splice(index, 1)
    if (!item) return
    next.splice(target, 0, item)
    layerOrder.value = vegetationEnabled.value ? next : [...next, 'satellite']
}
const lastPoiRadius = shallowRef<PlaceAnalysisResponse | null>(null)
const previousPoiRadius = shallowRef<PlaceAnalysisResponse | null>(null)
const highlightRadiusChanges = ref(false)

function resetRadiusComparison() {
    lastPoiRadius.value = null
    previousPoiRadius.value = null
    highlightRadiusChanges.value = false
}

function rememberPoiRadius(response: PlaceAnalysisResponse | null) {
    if (!radiusComparisonEnabled.value || response?.blocks.poi?.status !== 'READY' || response.radius_m !== appliedRadius.value) return
    if (lastPoiRadius.value?.radius_m !== response.radius_m) previousPoiRadius.value = lastPoiRadius.value
    lastPoiRadius.value = response
}

watch(() => analysis.blocks.poi.response, rememberPoiRadius, { flush: 'sync' })
watch(radiusComparisonEnabled, enabled => {
    resetRadiusComparison()
    if (enabled && analysis.blocks.poi.phase === 'ready') rememberPoiRadius(analysis.blocks.poi.response)
}, { flush: 'sync' })
watch([appliedRadius, activeTab, replacingSelection], () => { highlightRadiusChanges.value = false }, { flush: 'sync' })

const radiusComparison = computed(() => radiusComparisonEnabled.value && analysis.blocks.poi.phase === 'ready'
    && previousPoiRadius.value && lastPoiRadius.value ? compareRadii(previousPoiRadius.value, lastPoiRadius.value) : null)
const radiusMapChanges = computed(() => {
    if (!highlightRadiusChanges.value || !radiusComparison.value) return null
    return { previous: radiusComparison.value.previous,
        categories: radiusComparison.value.categories.filter(row =>
            shownPoiCategories.value.includes(row.category) && visibleMapCategories.value.includes(row.category)) }
})

function toggleRadiusChanges() {
    highlightRadiusChanges.value = !highlightRadiusChanges.value
    if (!highlightRadiusChanges.value) return
    if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
    void nextTick(() => mapRef.value?.fitRadiusComparison())
}

watch(realMapPois, () => { selectedPoiId.value = null })
watch([activeTab, listedPois, mapPois], () => {
    pointerPoi.value = null
    focusedPoi.value = null
})
watch(analysis.map, value => { if (value) displayedGeometry.value = value }, { flush: 'sync' })
watch(satelliteData, value => { if (value) satelliteCatalog.value = value }, { flush: 'sync' })
watch(() => analysis.blocks.satellite.response, response => {
    if (response?.radius_m === appliedRadius.value) satelliteNeedsRadius.value = false
})
watch(place, () => {
    if (comparing.value || secondPlace.value) {
        cancelSecondSelection(false)
        comparison.reset()
    }
    resetRadiusComparison()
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
    if (changed) { displayedGeometry.value = null; resetRadiusComparison() }
}, { flush: 'sync' })
watch([place, realDate, hasSelection], syncInput, { deep: true, flush: 'sync' })
const mapSatelliteMode = computed<SatelliteMode>(() => satelliteMode.value)
const mapShowStations = computed(() => showStations.value)
const mapCategoryFilter = computed<PoiCategory | null>(() => activeTab.value === 'objects' && activeCategory.value !== 'all' ? activeCategory.value : null)

function selectTab(tab: AnalysisTab) {
    if (!hasSelection.value) return
    if (comparing.value) closeComparison(false)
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
    const order = tabOrder.value
    const index = order.indexOf(activeTab.value)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? order.length - 1
        : event.key === 'ArrowLeft' ? (index - 1 + order.length) % order.length
            : (index + 1) % order.length
    const tab = order[next]!
    selectTab(tab)
    void nextTick(() => document.getElementById(`pa-tab-${tab}`)?.focus())
}

function normalizeRadius() {
    radius.value = nextRadius.value
}

function closeHeaderPopovers(event: PointerEvent) {
    if (!(event.target instanceof Element)) return
    if (!event.target.closest('.pa-place-menu-anchor, .pa-sheet-place')) placeMenuOpen.value = false
    if (!event.target.closest('.pa-radius')) radiusOpen.value = false
    if (!event.target.closest('.pa-preferences-control')) settingsOpen.value = false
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

function highlightPoi(id: string | null, origin: 'pointer' | 'focus') {
    if (origin === 'pointer') pointerPoi.value = id
    else focusedPoi.value = id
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
    selectedPoiId.value = id
    if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
    void nextTick(() => mapRef.value?.centerPoi(id))
}

function selectPoiFromMap(id: string) {
    const poi = mapPois.value.find(item => item.id === id)
    if (!poi) return
    sheet.open()
    selectTab('objects')
    if (activeCategory.value !== 'all') activeCategory.value = poi.category
    selectedPoiId.value = id
    scrollToPoi(id)
}

function clearPointDraft() {
    pendingPoint.value = null
    draftPreview.value = null
    pickMode.value = false
    moveMode.value = false
}

function enterPointMode(mode: 'pick' | 'move') {
    placeMenuOpen.value = false
    searchModeOpen.value = false
    radiusOpen.value = false
    mapMenu.value = null
    cancelSelectionCheck()
    pointReference.cancelTransition()
    localSearchRef.value?.clearDraft()
    geocodingRef.value?.clearDraft()
    clearPointDraft()
    sheet.beginPicking()
    pickMode.value = mode === 'pick'
    moveMode.value = mode === 'move'
    void nextTick(() => mapRef.value?.focusMap())
}

function onMapPoint(point: AnalysisPoint) {
    placeMenuOpen.value = false
    mapMenu.value = null
    const wasDraft = !!pendingPoint.value
    localSearchRef.value?.clearDraft()
    pointReference.cancelTransition()
    geocodingRef.value?.clearDraft()
    geocodingPreview.value = null
    void validateSelection(point, preview => {
        sheet.beginPicking()
        pendingPoint.value = point
        draftPreview.value = preview
        pickMode.value = false
        void nextTick(() => confirmPointButton.value?.focus())
    }, {
        previewRadius: draftAnalysisRadius.value,
        reject: wasDraft ? () => mapRef.value?.restorePendingPoint() : undefined,
    })
}

function onPointDrag(point: AnalysisPoint) {
    if (!movingPoint.value) {
        onMapPoint(point)
        return
    }
    if (point.lon === place.value.lon && point.lat === place.value.lat) return
    void validateSelection(point, () => {
        commitPoint(point)
        void nextTick(focusPlaceControl)
    }, { reject: () => mapRef.value?.restorePendingPoint() })
}

function applyRadius() {
    if (!hasSelection.value || nextRadius.value === appliedRadius.value || geocodingAuthorizationExpired.value) return
    appliedRadius.value = nextRadius.value
    syncInput()
    satelliteNeedsRadius.value = vegetationEnabled.value && analysis.blocks.satellite.response?.radius_m !== appliedRadius.value
    void analysis.load('poi')
}

function commitRadius() {
    normalizeRadius()
    if (!pendingPoint.value) {
        if (!pickMode.value && !moveMode.value) applyRadius()
        return
    }
    if (draftPreview.value?.radius_m === nextRadius.value || checkingSelection.value) return
    void validateSelection(pendingPoint.value, preview => { draftPreview.value = preview }, { previewRadius: nextRadius.value })
}

function returnToCity() {
    cancelSelectionCheck()
    if (moveMode.value || pendingPoint.value) clearPointDraft()
    sheet.endPicking()
    mapRef.value?.showCity(cityCenter)
}

function commitPoint(point: AnalysisPoint) {
    pointReference.cancelTransition()
    localSearchRef.value?.clearDraft()
    geocodingRef.value?.clearSelection()
    geocodingSelection.value = null
    geocodingAuthorizationExpired.value = false
    clearPointDraft()
    place.value = { id: null, label: 'Точка на карте', ...point }
    hasSelection.value = true
    runAnalysis()
}

function confirmPoint() {
    if (!pendingPoint.value || checkingSelection.value) return
    if (pickingSecond.value) {
        const point = pendingPoint.value
        acceptSecond({ kind: 'point', ...point }, point, `Точка ${formatCoord(point.lat)}, ${formatCoord(point.lon)}`)
        return
    }
    cancelSelectionCheck()
    commitPoint(pendingPoint.value)
    void nextTick(focusPlaceControl)
}

function cancelPoint() {
    if (pickingSecond.value) { cancelSecondSelection(); return }
    if (hasSelection.value) radius.value = appliedRadius.value
    cancelSelectionCheck()
    pointReference.cancelTransition()
    clearPointDraft()
    sheet.endPicking()
    void nextTick(focusPlaceControl)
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
    sheet.open()
    selectTab('air')
    selectStation(id)
}

function showStationOnMap() {
    const target = stationToShow.value
    if (!target) return
    if (mobile.value) sheetPosition.value = 'collapsed'
    void nextTick(() => {
        mapRef.value?.fitStation(target.point)
        mapRef.value?.focusMap()
    })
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
    <div class="pa-page" @pointerdown="closeHeaderPopovers">
        <a class="pa-skip" href="#pa-panel" @click="skipToResults">К содержанию анализа</a>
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
            <div class="pa-search-fields" :inert="pickingSecond || searchingSecond">
                <LocalAddressSearch ref="localSearchRef" v-model:query="searchQuery" :enabled="searchMode === 'local'" @selected="acceptLocalAddress"
                    @external-search="setSearchMode('geoapify', true)" />
                <GeocodingSearch ref="geocodingRef" v-model:query="searchQuery" :enabled="searchMode === 'geoapify'" :point="pickingSecond ? null : referencePoint" :selection-error="selectionError"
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
            <div class="pa-place-controls" :inert="pickingSecond || searchingSecond">
                <div class="pa-place-menu-anchor">
                    <button ref="placeButton" class="pa-search-point" type="button"
                        :aria-pressed="!hasSelection || pickMode || moveMode ? pickMode || moveMode : undefined"
                        :aria-expanded="hasSelection && !replacingSelection ? placeMenuOpen : undefined"
                        :aria-controls="hasSelection ? 'pa-place-menu' : undefined"
                        :title="hasSelection ? analysisPlaceLabel : undefined" :disabled="!!pendingPoint" @click="activatePlaceControl">
                        <MapPin :size="16" aria-hidden="true" />
                        <span>{{ hasSelection ? analysisPlaceLabel : 'Точка на карте' }}</span>
                        <ChevronDown v-if="hasSelection && !replacingSelection" :size="14" aria-hidden="true" />
                    </button>
                    <section v-if="hasSelection" v-show="placeMenuOpen" id="pa-place-menu" ref="placeMenu"
                        class="pa-place-menu" aria-label="Анализируемое место" tabindex="-1"
                        @focusout="leavePlaceMenu" @keydown.esc.stop="closePlaceMenu">
                        <h2>{{ analysisPlaceLabel }}</h2>
                        <PointAddressReference v-if="showPointReference" :candidates="pointCandidates" :status="pointStatus"
                            :transition-pending="transitionPending" :transition-error="transitionError"
                            @analyze="pointReference.analyzeAddress" @retry="pointReference.retry" />
                        <button v-if="hasFreePoint" class="pa-outline" type="button" @click="enterPointMode('move')">
                            <Move :size="15" aria-hidden="true" /> Переместить точку
                        </button>
                        <button class="pa-outline" type="button" @click="enterPointMode('pick')">
                            <MapPin :size="15" aria-hidden="true" /> Выбрать другую точку
                        </button>
                    </section>
                </div>
                <div class="pa-radius" @keydown.esc.stop="closeRadius">
                    <button ref="radiusToggle" class="pa-outline pa-radius__toggle" type="button" :aria-expanded="radiusOpen"
                        :disabled="pickMode || moveMode" aria-controls="pa-radius-options" @click="radiusOpen = !radiusOpen">
                        Радиус{{ comparing ? ' А' : '' }} {{ nextRadius }} м <ChevronDown :size="14" aria-hidden="true" />
                    </button>
                    <div v-show="radiusOpen" id="pa-radius-options" class="pa-radius__options">
                        <label for="pa-radius-number">{{ comparing ? 'Радиус места А:' : 'Радиус анализа:' }}</label>
                        <input id="pa-radius-number" v-model.number="radius" class="pa-radius__number" type="number" min="200" max="1000" step="1" @change="commitRadius" @keydown.enter.prevent="commitRadius">
                        <span class="pa-radius__unit">м</span>
                        <input v-model.number="radius" class="pa-radius__range" type="range" min="200" max="1000" step="50"
                            :aria-label="comparing ? 'Радиус места А' : 'Радиус анализа'" @change="commitRadius">
                    </div>
                </div>

            </div>
            <div class="pa-preferences-control" @keydown.esc.stop="closePreferences">
                <button ref="preferencesButton" class="pa-outline pa-preferences-button" type="button" aria-label="Настройки"
                    :aria-expanded="settingsOpen" aria-controls="pa-preferences" @click="settingsOpen = !settingsOpen">
                    <Settings :size="18" aria-hidden="true" /><span>Настройки</span>
                </button>
                <section v-show="settingsOpen" id="pa-preferences" class="pa-preferences" aria-label="Настройки PlaceLens">
                    <h2>Внешний вид</h2>
                    <label class="pa-preference-theme">
                        <span>Тема сайта</span>
                        <select v-model="siteTheme">
                            <option value="system">Системная</option>
                            <option value="light">Светлая</option>
                            <option value="dark">Тёмная</option>
                        </select>
                    </label>
                    <h2>Обзор места</h2>
                    <label class="pa-layer-row">
                        <input v-model="placeSummaryEnabled" type="checkbox">
                        <span>Кратко о месте</span>
                    </label>
                    <label class="pa-layer-row">
                        <input v-model="radiusComparisonEnabled" type="checkbox">
                        <span>Сравнивать с предыдущим радиусом</span>
                    </label>
                    <h2>Дополнительные данные</h2>
                    <label class="pa-layer-row">
                        <input ref="vegetationToggle" type="checkbox" :checked="vegetationEnabled" aria-describedby="pa-vegetation-hint"
                            @change="setVegetationEnabled(($event.target as HTMLInputElement).checked)">
                        <span>Показывать растительность (NDVI)</span>
                    </label>
                    <p id="pa-vegetation-hint">NDVI показывает, где на снимках Sentinel-2 заметнее растительность. Снег и облака могут искажать значения.</p>
                </section>
            </div>
        </header>

        <div ref="workspace" class="pa-body" :class="{ 'is-resizing': sidebarDragging }"
            :style="[sidebarStyle, { '--pa-map-inset': `${sheetInset}px` }]">
            <aside id="pa-panel" ref="sheetPanel" class="pa-panel" aria-label="Панель анализа места"
                :data-position="sheetPosition" :class="{ 'is-picking': sheetHidden, 'is-dragging': sheetDragHeight !== null }" :inert="sheetHidden"
                :style="sheetDragHeight === null ? undefined : { '--pa-sheet-drag': `${sheetDragHeight}px` }"
                @keydown.esc="collapseSheet">
                <button ref="sheetHandle" class="pa-sheet-handle" type="button"
                    :aria-label="`${sheetAction}. Панель ${sheetLabels[sheetPosition]}`"
                    :aria-expanded="!sheetClosed" aria-controls="pa-sheet-content"
                    @pointerdown="sheet.pointerDown" @pointermove="sheet.pointerMove" @pointerup="sheet.pointerEnd" @pointercancel="sheet.pointerEnd"
                    @lostpointercapture="sheet.pointerEnd" @click="$event.detail === 0 && sheet.cycle()" @keydown="sheet.keydown">
                    <span class="pa-sheet-handle__grip" aria-hidden="true" />
                    <span>
                        {{ sheetAction }}
                        <small v-if="sheetClosed && !hasSelection">Найдите адрес или коснитесь карты</small>
                    </span>
                    <component :is="sheetPosition === 'full' ? ChevronDown : ChevronUp" :size="15" aria-hidden="true" />
                </button>
                <div id="pa-sheet-content" class="pa-panel__content" :inert="sheetClosed">
                    <nav v-show="!comparing" class="pa-tabs" role="tablist" aria-label="Разделы анализа">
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
                            :aria-label="tabLabels[tab]"
                            :aria-controls="`pa-panel-${tab}`"
                            :tabindex="activeTab === tab ? 0 : -1"
                            @click="selectTab(tab)"
                            @keydown="tabKey"
                        ><component :is="tabIcons[tab]" :size="15" aria-hidden="true" /><span :class="{ 'pa-tab-vegetation': tab === 'satellite' }">{{ tabLabels[tab] }}</span>
                            <span v-if="tab === 'satellite'" class="pa-tab-vegetation-short" aria-hidden="true">Зелень</span></button>
                    </nav>

                    <div v-if="comparing" class="pa-panel__details">
                        <div class="pa-panel__scroll">
                            <PlaceComparisonPanel :active="comparisonSide" :label-a="analysisPlaceLabel"
                                :label-b="secondPlace?.label ?? null" :radius-a="appliedRadius" :radius-b="secondInput?.radius_m ?? null"
                                :date-a="realDate || null" :dates-a="satelliteCatalogData?.available_dates.map(item => item.date) ?? []"
                                :date-b="secondInput?.date ?? null" :dates-b="secondDates" :side-a="firstSummary" :side-b="secondSummary"
                                :can-edit-a="!geocodingAuthorizationExpired && !replacingSelection" :can-edit-date-a="!satelliteNeedsRadius && satelliteStaleRadius === null"
                                :differences="comparisonDifferences" :vegetation="vegetationEnabled" :choosing="searchingSecond || pickingSecond" :retryable="secondRetryable"
                                @close="closeComparison" @activate="setComparisonSide" @address="startSecondAddress" @point="startSecondPoint"
                                @radius="changeComparisonRadius" @date="changeComparisonDate" @retry="comparison.retry">
                                <div v-if="searchingSecond">
                                    <LocalAddressSearch ref="secondSearch" v-model:query="secondQuery" :enabled="true"
                                        id-prefix="pa-local-b" label="Поиск адреса места Б" :allow-external="false" @selected="acceptSecondAddress" />
                                    <p v-if="selectionIssue" class="pa-note" role="status">{{ selectionIssue === 'outside'
                                        ? 'Место Б должно быть в пределах Красноярска.' : 'Не удалось проверить место Б. Повторите выбор.' }}</p>
                                    <button type="button" class="pa-outline" @click="cancelSecondSelection()">Отмена выбора адреса Б</button>
                                </div>
                            </PlaceComparisonPanel>
                        </div>
                    </div>
                    <div v-else class="pa-panel__details">
                        <div v-if="hasSelection && (mobile || replacingSelection || geometryStale || analysisLoading)" class="pa-selection-context">
                            <div v-if="mobile" class="pa-sheet-place-row">
                                <h1 class="pa-sheet-place" :aria-label="analysisPlaceLabel">
                                    <button ref="sheetPlaceButton" class="pa-outline" type="button" :aria-expanded="placeMenuOpen"
                                        :aria-label="`Действия для места: ${analysisPlaceLabel}`" aria-controls="pa-place-menu" @click="togglePlaceMenu(true)">
                                        <span>{{ analysisPlaceLabel }}</span><ChevronDown :size="15" aria-hidden="true" />
                                    </button>
                                </h1>
                                <button v-if="activeTab === 'overview'" ref="compareButton" type="button" class="pa-outline pa-sheet-compare"
                                    aria-label="Сравнить с другим местом" @click="openComparison">Сравнить</button>
                            </div>
                            <p v-if="replacingSelection" class="pa-radius-note" role="status">Предыдущее место</p>
                            <p v-else-if="geometryStale" class="pa-radius-note" role="status">На карте прежний контур · {{ mapRadius }} м</p>
                            <button v-if="analysisLoading" class="pa-outline pa-cancel-loading" type="button"
                                @click="analysis.cancelLoading()">Отменить загрузку</button>
                        </div>

                        <div ref="resultsPanel" :id="`pa-panel-${activeTab}`" class="pa-panel__scroll" role="tabpanel" :aria-labelledby="`pa-tab-${activeTab}`">
                            <PlaceAnalysisWind v-if="mobile && windEnabled" class="pa-wind--sheet"
                                :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="showingSecond ? null : stationSide"
                                @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                            <button v-if="!mobile && hasSelection && activeTab === 'overview'" ref="compareButton" type="button"
                                class="pa-outline" @click="openComparison">Сравнить с другим местом</button>
                            <PlaceAnalysisGuide v-if="hasSelection && (activeTab === 'air' || activeTab === 'satellite')" :key="activeTab" :topic="activeTab" />
                            <div v-if="!hasSelection" id="pa-selection-hint" class="pa-selection-hint">
                                <MapPin :size="28" aria-hidden="true" />
                                <h2>Сначала выберите место</h2>
                                <p>Найдите и выберите адрес в поиске или нажмите «Точка на карте». После выбора станут доступны разделы и анализ места.</p>
                            </div>
                            <PlaceAnalysisResults v-else :tab="activeTab" :blocks="analysis.blocks" :selected-poi="selectedPoiId" :category="activeCategory" :enabled-categories="shownPoiCategories"
                                :items="listedPois" :highlighted-poi="highlightedPoi" :mapped-pois="mapPois"
                                :in-view-poi-ids="mapRef?.mapReady ? mapRef.visiblePoiIds : null"
                                :map-objects-visible="someMapCategoriesVisible" :available-categories="availablePoiCategories"
                                :satellite-scope="satelliteScope" :applied-radius="appliedRadius" :can-load="!!analysis.input.value"
                                :place-summary-enabled="placeSummaryEnabled" :radius-comparison="radiusComparison"
                                :radius-highlighted="highlightRadiusChanges" @toggle-radius-highlight="toggleRadiusChanges"
                                :vegetation-enabled="vegetationEnabled" :satellite-stale-radius="satelliteStaleRadius"
                                :satellite-needs-radius="satelliteNeedsRadius" :can-load-satellite="!geocodingAuthorizationExpired" :date="realDate" :satellite-mode="satelliteMode" :satellite-catalog="satelliteCatalog"
                                :selected-station="selectedStationId" :air-hour-rows="hourRows"
                                :offscreen-air-hour="showAirHour ? null : explicitHour" :default-air-hour="defaultHour" @clear-air-hour="clearPickedHour()"
                                @load="loadBlock" @open="openAnalysisTab" @poi="selectPoi" @highlight-poi="highlightPoi" @category="selectCategory" @toggle-category="togglePoiCategory"
                                @date="chooseSatelliteDate" @satellite-mode="satelliteMode = $event" @satellite-scope="satelliteScope = $event"
                                @station="selectStation" @summary-station="selectStationFromMap" @vegetation-settings="openVegetationSettings">
                                <template #air-history>
                                    <div ref="inlineAirHistory"></div>
                                </template>
                            </PlaceAnalysisResults>
                        </div>
                    </div>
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
                    <small v-if="mapRef?.basemapMode === 'loading'" class="pa-map-basemap-status" role="status">Загрузка подложки…</small>
                    <small v-else-if="mapRef?.basemapMode === 'satellite'" class="pa-map-basemap-status">
                        Дата съёмки не указана
                    </small>
                    <button ref="mapViewToggle" class="pa-map-menu-toggle" type="button" aria-label="Вид карты" title="Вид карты"
                        :aria-expanded="mapMenu === 'view'" aria-controls="pa-map-view"
                        @click="mapMenu = mapMenu === 'view' ? null : 'view'">
                        <MapIcon :size="16" aria-hidden="true" />
                        <span>Вид карты</span>
                        <ChevronDown :size="14" aria-hidden="true" />
                    </button>
                    <aside id="pa-map-view" v-show="mapMenu === 'view'" class="pa-map-popover pa-map-view" aria-label="Вид карты">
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
                                <option value="">Как на сайте</option>
                                <option v-for="item in mapThemes" :key="item.key" :value="item.key">{{ item.label }}</option>
                            </select>
                        </label>
                        <small v-if="mapRef?.terrainEnabled" class="pa-layer-sub">При приближении видны здания с приблизительными высотами.</small>
                    </aside>
                    <button ref="layersToggle" class="pa-map-menu-toggle" type="button" aria-label="Слои карты" title="Слои карты"
                        :aria-expanded="mapMenu === 'layers'" aria-controls="pa-layers-body"
                        @click="mapMenu = mapMenu === 'layers' ? null : 'layers'">
                        <Layers :size="16" aria-hidden="true" />
                        <span>Слои карты</span>
                        <ChevronDown :size="14" aria-hidden="true" />
                    </button>
                    <aside id="pa-layers-body" v-show="mapMenu === 'layers'" class="pa-map-popover pa-layers" aria-label="Слои карты">
                        <div v-for="(key, index) in visibleLayerOrder" :key="key" class="pa-layer-item" :data-layer-key="key">
                            <label class="pa-layer-row">
                                <input v-if="key === 'objects'" type="checkbox" :checked="allMapCategoriesVisible"
                                    :indeterminate.prop="someMapCategoriesVisible && !allMapCategoriesVisible"
                                    @change="setMapCategories(($event.target as HTMLInputElement).checked)">
                                <input v-else-if="key === 'satellite'" v-model="showSatellite" type="checkbox" :disabled="!showingSecond && satelliteNeedsRadius">
                                <input v-else-if="key === 'stations'" v-model="showStations" type="checkbox">
                                <input v-else v-model="showRadius" type="checkbox">
                                <component :is="layerIcons[key]" class="pa-layer-icon" :size="15" aria-hidden="true" />
                                <span>{{ layerLabel(key) }}</span>
                            </label>
                            <button v-if="key === 'objects'" class="pa-map-categories-toggle" type="button"
                                :aria-expanded="mapCategoriesOpen" aria-controls="pa-map-categories"
                                aria-label="Категории объектов на карте" @click="mapCategoriesOpen = !mapCategoriesOpen">
                                <ChevronDown :size="15" aria-hidden="true" />
                            </button>
                            <div v-show="layerOrderOpen" class="pa-layer-order" role="group" :aria-label="`Порядок слоя «${layerLabel(key)}»`">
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
                                    :disabled="index === visibleLayerOrder.length - 1"
                                    :aria-label="`Опустить слой «${layerLabel(key)}»`"
                                    @click="moveLayer(index, 1)"
                                ><ChevronDown :size="13" aria-hidden="true" /></button>
                            </div>
                            <div v-if="key === 'objects'" v-show="mapCategoriesOpen" id="pa-map-categories"
                                class="pa-map-categories" role="group" aria-label="Объекты на карте">
                                <label v-for="category in availableMapCategories" :key="category" class="pa-layer-row">
                                    <input type="checkbox" :checked="!hiddenMapCategories.includes(category)"
                                        @change="hiddenMapCategories = hiddenMapCategories.includes(category)
                                            ? hiddenMapCategories.filter(item => item !== category) : [...hiddenMapCategories, category]">
                                    <component :is="categoryIcons[category]" :size="16" :class="`pa-summary-icon--${category}`" aria-hidden="true" />
                                    <span>{{ category === 'grocery' ? 'Магазины' : categoryMeta[category].label }}</span>
                                </label>
                            </div>
                            <label v-if="key === 'satellite' && showSatellite && (showingSecond || !satelliteNeedsRadius)" class="pa-opacity">
                                <span>Непрозрачность:</span>
                                <input v-model.number="satelliteOpacity" type="range" min="0" max="1" step="0.05" aria-label="Непрозрачность спутникового слоя" title="0% — слой невидим, 100% — полностью непрозрачен">
                                <output>{{ Math.round(satelliteOpacity * 100) }}%</output>
                            </label>
                        </div>
                        <label v-if="activeTab === 'air'" class="pa-layer-row">
                            <input v-model="showWind" type="checkbox">
                            <Wind :size="15" aria-hidden="true" />
                            <span>Ветер</span>
                        </label>
                        <label class="pa-layer-row">
                            <input v-model="showServiceBoundary" type="checkbox">
                            <span class="pa-service-boundary-swatch" aria-hidden="true" />
                            <span>Граница территории анализа</span>
                        </label>
                        <button class="pa-layer-order-toggle" type="button" :aria-pressed="layerOrderOpen"
                            @click="layerOrderOpen = !layerOrderOpen">Порядок слоёв</button>

                        <section v-if="ndviLegendVisible" class="pa-legend" aria-label="Легенда NDVI">
                            <h3 class="pa-legend__heading">
                                <button class="pa-legend__toggle" type="button" :aria-expanded="ndviLegendOpen"
                                    aria-controls="pa-ndvi-legend-body" @click="ndviLegendOpen = !ndviLegendOpen">
                                    <span>Легенда NDVI</span>
                                    <ChevronDown :size="14" :class="{ 'is-open': ndviLegendOpen }" aria-hidden="true" />
                                </button>
                            </h3>
                            <div v-show="ndviLegendOpen" id="pa-ndvi-legend-body">
                                <div v-for="legendClass in activeSatelliteLegend!.classes" :key="legendClass.label" class="pa-legend__row">
                                    <span class="pa-legend__swatch" :style="{ background: legendClass.color }" aria-hidden="true" />
                                    {{ legendClass.label }}
                                </div>
                                <div class="pa-legend__row">
                                    <span class="pa-legend__swatch pa-legend__swatch--unknown" aria-hidden="true" />
                                    {{ activeSatelliteLegend!.unknown.label }}
                                </div>
                            </div>
                        </section>
                        <div v-if="activeTab === 'air'" class="pa-legend">
                            <strong class="pa-legend__title">Условные обозначения</strong>
                            <div v-if="mapStations.length" class="pa-legend__row"><RadioTower class="pa-legend__icon" :size="14" aria-hidden="true" /> Станция мониторинга</div>
                            <div v-if="windArrow" class="pa-legend__row"><Wind class="pa-legend__icon" :size="14" aria-hidden="true" /> Стрелка показывает, куда дует ветер</div>
                            <div v-if="windStationLine" class="pa-legend__row"><span class="pa-wind-line-key" aria-hidden="true" /> Выбранное место и станция</div>
                            <p v-else-if="airData?.stations.length" class="pa-legend__note">В выпуске нет станций с координатами для карты. Список станций доступен во вкладке «Воздух».</p>
                            <div class="pa-legend__row"><CircleDashed class="pa-legend__icon" :size="14" aria-hidden="true" /> Радиус анализа ({{ mapRadius }} м)</div>
                        </div>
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
                    :theme="resolvedMapTheme"
                    :center="showingSecond ? secondMap?.place.point ?? secondPlace!.point : mapCenter"
                    :bottom-inset="mapBottomInset"
                    :covered-bottom="sheetInset"

                    :analysis-area="(showingSecond ? secondMap : displayedGeometry)?.analysis_area ?? null"
                    :radius-comparison="showingSecond ? null : radiusMapChanges"
                    :show-place-pin="hasSelection && !moveMode"
                    :geometry-stale="showingSecond ? !secondMap : geometryStale || replacingSelection"
                    :analysis-bounds="(showingSecond ? secondMap : displayedGeometry)?.analysis_bounds ?? null"
                    :radius="currentMapRadius"
                    :pois="showingSecond ? secondMapPoi : mapPois"
                    :stations="showingSecond ? secondMapStations : mapStations"
                    :air-hour-rows="showingSecond ? secondReadings : hourRows"
                    :poi-distances-known="true"
                    :tab="showingSecond ? 'overview' : activeTab"
                    :show-objects="someMapCategoriesVisible"
                    :show-satellite="vegetationEnabled && showSatellite"
                    :show-stations="mapShowStations"
                    :show-radius="showRadius"
                    :show-service-boundary="showServiceBoundary"
                    :layer-order="visibleLayerOrder"
                    :satellite-mode="mapSatelliteMode"
                    :satellite-scope="satelliteScope"
                    :satellite-opacity="satelliteOpacity"
                    :satellite-layers="activeSatelliteLayers"
                    :category-filter="showingSecond ? null : mapCategoryFilter"
                    :address-preview="searchingSecond ? secondSearch?.preview : pickMode || moveMode || searchMode !== 'local' ? null : localSearchRef?.preview"
                    :selected-poi="showingSecond ? secondPoi : selectedPoiId"
                    :highlighted-poi="showingSecond ? secondHighlight : highlightedPoi" :poi-numbers="showingSecond ? noPoiNumbers : poiNumbers"
                    :selected-station="showingSecond ? secondStation?.id ?? null : selectedStationId"
                    :station-context="showingSecond ? null : stationContext"
                    :wind-arrow="windArrow"
                    :wind-station-line="showingSecond ? null : windStationLine"
                    @open-wind="focusWindSummary"
                    :pending-point="geocodingPreview ?? pendingPoint ?? movingPoint"
                    :pending-draggable="!!geocodingPreview || !!pendingPoint || moveMode"
                    :draft-area="draftPreview?.radius_m === draftAnalysisRadius ? draftPreview.analysis_area : null"
                    :move-mode="moveMode"
                    :draft-mode="!!pendingPoint"
                    :pending-street="geocodingStreetPreview"
                    :pick-mode="pickMode"
                    :checking-selection="checkingSelection"
                    @select-point="onMapPoint"
                    @drag-point="onPointDrag"
                    @highlight-address="(id, source) => (searchingSecond ? secondSearch : localSearchRef)?.highlightFromMap(id, source)"
                    @select-address="(searchingSecond ? secondSearch : localSearchRef)?.choose($event)"
                    @cancel-pick="cancelPoint"
                    @select-poi="selectComparisonMapPoi"
                    @highlight-poi="(id, source) => showingSecond ? secondHighlight = id : highlightPoi(id, source)"
                    @select-station="showingSecond ? comparison.stationId.value = $event : selectStationFromMap($event)"
                    @retry-satellite="showingSecond ? comparison.retry('satellite') : loadBlock('satellite')"
                >
                    <template v-if="pickMode || checkingSelection || selectionIssue" #selection>
                        <div v-if="pickMode" class="pa-pick-hint" @keydown.esc.stop="cancelPoint">
                            <span role="status">Укажите точку на карте</span>
                            <button class="pa-outline" type="button" @click="cancelPoint">Отмена</button>
                        </div>
                        <p v-if="checkingSelection" class="pa-map-alert" role="status">Проверяем границу Красноярска…</p>
                        <p v-else-if="selectionIssue" class="pa-map-alert" role="alert">
                            <TriangleAlert :size="16" aria-hidden="true" />
                            <span v-if="selectionIssue === 'outside'">Точку для анализа можно выбрать только в пределах Красноярска.</span>
                            <span v-else>Не удалось проверить границу Красноярска. Выберите точку ещё раз.</span>
                            <button v-if="selectionIssue === 'outside'" type="button" class="pa-outline" @click="returnToCity">Вернуться к Красноярску</button>
                        </p>
                    </template>
                    <template v-if="!showingSecond && (showAirHour || stationToShow)" #air-hour>
                        <section v-if="showAirHour" class="pa-air-map-hour"
                            :class="{ 'pa-air-map-hour--overview': activeTab !== 'air' && !explicitHour }"
                            :aria-label="explicitHour ? 'Выбранный час PM2,5' : 'Последний час PM2,5'">
                            <div class="pa-air-map-hour__heading">
                                <div>
                                    <strong>PM2,5, мкг/м³</strong>
                                    <time v-if="selectedHour" :datetime="selectedHour.replace(' ', 'T')">{{ airHourLabel(selectedHour) }}</time>
                                </div>
                                <button v-if="explicitHour" type="button" class="pa-icon-button"
                                    :aria-label="defaultHour ? 'Вернуться к последнему часу' : 'Снять выбор часа'" @click="clearPickedHour(true)">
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
                        <div v-if="stationToShow" class="pa-air-map-hour">
                            <button class="pa-outline" type="button" @click="showStationOnMap">{{ stationToShow.label }}</button>
                        </div>
                    </template>
                </PlaceAnalysisMap>

                <PlaceAnalysisWind v-if="!mobile && windMapVisible" ref="mapWindCard" class="pa-wind--map"
                    :current="currentWind" :rose="windRose" :rose-open="roseOpen" :station-side="showingSecond ? null : stationSide"
                    @toggle="roseOpen = !roseOpen" @retry-current="retryCurrentWind" @retry-rose="retryWindRose" />
                <button v-if="mobile && windMapVisible && (sheetClosed || sheetPosition === 'half')"
                    type="button" class="pa-outline pa-wind-mobile" aria-controls="pa-wind-summary" @click="focusWindSummary">
                    <Wind :size="16" aria-hidden="true" /> {{ mobileWindLabel }}
                </button>

                <div v-if="moveMode" ref="moveHint" class="pa-move-hint" @keydown.esc.stop="cancelPoint">
                    <p role="status">Перенос точки. Перетащите маркер или нажмите Enter, чтобы взять центр карты. Расчёт начнётся после проверки места.</p>
                    <button class="pa-outline" type="button" @click="cancelPoint">Отмена</button>
                </div>
                <div v-if="pendingPoint" ref="pointCard" class="pa-point-card" role="dialog" aria-label="Подтвердите точку" @keydown.esc.stop="cancelPoint">
                    <div class="pa-point-card__head">
                        <strong>Подтвердите точку</strong>
                    </div>
                    <p>Перетащите маркер, чтобы уточнить место.</p>
                    <p>Координаты: {{ formatCoord(pendingPoint.lat) }}, {{ formatCoord(pendingPoint.lon) }}</p>
                    <p class="pa-point-card__radius">Радиус {{ draftAnalysisRadius }} м</p>
                    <PointAddressReference :candidates="pointCandidates" :status="pointStatus" :transition-pending="transitionPending"
                        :transition-error="transitionError" @analyze="pointReference.analyzeAddress">
                        <template #point>
                            <button ref="confirmPointButton" class="pa-primary" type="button" :disabled="checkingSelection" @click="confirmPoint">{{ pickingSecond ? 'Использовать точку для Б' : 'Использовать точку' }}</button>
                        </template>
                    </PointAddressReference>
                    <button type="button" class="pa-outline pa-point-cancel" @click="cancelPoint">Отмена</button>
                </div>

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
