<script setup lang="ts">
import { computed, h, onBeforeUnmount, onMounted, ref, render, watch, type Component } from 'vue'
import { ArrowUp, BusFront, Pill, RadioTower, ShoppingBasket, Trees, TriangleAlert, Baby, GraduationCap } from '@lucide/vue'
import {
    Map as MapLibreMap,
    LngLatBounds,
    Marker,
    ScaleControl,
    setWorkerUrl,
    type ExpressionSpecification,
    type GeoJSONSource,
    type MapSourceDataEvent,
    type StyleSpecification,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import basemap from '@/maps/basemap.json'
import googleMapsLogo from '@/maps/google-maps-attribution.png'
import { useImageryBasemap } from '@/composables/useImageryBasemap'
import { applyBasemapTheme, themedBasemap, type MapTheme } from '@/utils/mapTheme'
import {
    categoryMeta,
    type AnalysisLayer,
    type AnalysisTab,
    type AnalysisPoint,
    type PoiCategory,
    type SatelliteMode,
} from '@/place-analysis'
import { satelliteClipLayers } from '@/utils/satelliteClip'
import { addressFeatures, type AddressSearchPreview } from '@/utils/addressMap'
import type { Feature, FeatureCollection, Polygon, MultiPolygon, Point } from 'geojson'
import { airReadingLabel } from '@/utils/airObservation'
import type { AirObservation, SatelliteLayerKey, SatelliteRasterSource } from '@/types/placeAnalysis'
import type { RadiusComparison } from '@/utils/radiusComparison'
import type { StationLink } from '@/api/weather'

const props = withDefaults(defineProps<{
    addressPreview?: AddressSearchPreview | null
    showPlacePin?: boolean
    geometryStale?: boolean
    center: AnalysisPoint
    theme: MapTheme
    bottomInset?: () => number
    coveredBottom?: number
    radius: number
    pois: { id: string; category: PoiCategory; name: string; lon: number; lat: number; distance_m: number; geometry?: Point | Polygon | MultiPolygon }[]
    analysisArea?: Polygon | null
    radiusComparison: Pick<RadiusComparison, 'previous' | 'categories'> | null
    analysisBounds?: [number, number, number, number] | null
    stations?: { id: string; name: string; lon: number; lat: number }[]
    poiDistancesKnown: boolean
    tab: AnalysisTab
    showObjects: boolean
    showSatellite: boolean
    showStations: boolean
    airHourRows: ReadonlyMap<string, AirObservation> | null
    showRadius: boolean
    showServiceBoundary: boolean
    layerOrder: AnalysisLayer[]
    satelliteMode: SatelliteMode
    satelliteScope: 'territory' | 'circle'
    satelliteOpacity: number
    satelliteLayers: Partial<Record<SatelliteLayerKey, SatelliteRasterSource>> | null
    categoryFilter: PoiCategory | null
    selectedPoi: string | null
    highlightedPoi: string | null
    poiNumbers: ReadonlyMap<string, number>
    selectedStation: string | null
    stationContext: AnalysisPoint | null
    windArrow: { reference: AnalysisPoint; direction: number; label: string } | null
    windStationLine: StationLink | null
    pendingDraggable?: boolean
    pendingStreet?: boolean
    draftArea?: Polygon | null
    draftMode?: boolean
    moveMode?: boolean
    pendingPoint: AnalysisPoint | null
    pickMode: boolean
    checkingSelection: boolean
}>(), { satelliteOpacity: .75, showPlacePin: true, geometryStale: false, analysisArea: null, analysisBounds: null, stations: () => [], addressPreview: null, pendingDraggable: false })

const stations = computed(() => props.stations)
const poiCategory = computed(() => props.tab === 'objects' ? props.categoryFilter : null)
const addedRadiusPoiIds = computed(() => new Set(props.radiusComparison?.categories.flatMap(row => row.added.map(poi => poi.id))))

const emit = defineEmits<{ 'select-point': [point: AnalysisPoint]; 'drag-point': [point: AnalysisPoint]; 'select-station': [id: string]; 'select-poi': [id: string]; 'highlight-poi': [id: string | null, source: 'pointer' | 'focus']; 'cancel-pick': []; 'highlight-address': [id: string | null, source: 'pointer' | 'focus']; 'select-address': [id: string]; 'retry-satellite': []; 'open-wind': [] }>()
const theme = computed(() => props.theme)
const categoryIcons: Record<PoiCategory, Component> = {
    grocery: ShoppingBasket, pharmacy: Pill, official_stop: BusFront, park: Trees, school: GraduationCap, kindergarten: Baby,
}
const container = ref<HTMLElement | null>(null)
const imageryAttributionTarget = ref<HTMLElement | null>(null)
const mapStatus = ref<'loading' | 'ready' | 'error'>('loading')
const mapStatusText = ref('Загрузка карты…')
const vectorBasemapSourceId = 'openmaptiles'
const serviceBoundarySourceId = 'pa-service-boundary'
const serviceBoundaryUrl = new URL('../../../gis/krasnoyarsk-boundary.geojson', import.meta.url).href
const serviceBoundaryLayers = ['pa-service-boundary-casing', 'pa-service-boundary-line']
const terrainSourceId = 'pa-terrain'
const buildingsLayerId = 'pa-buildings-3d'
const buildingsMinZoom = 15
const buildingsColors = { light: '#a0aba4', streets: '#aea396', bright: '#aea396', dark: '#657589' }
const terrainEnabled = ref(false)
const terrainError = ref(false)
const visibleStationIds = ref<string[]>([])
const visiblePoiIds = ref<string[]>([])
const mapReady = computed(() => mapStatus.value === 'ready')
const canZoomIn = ref(false)
const canZoomOut = ref(false)
let terrainLoadTimer: ReturnType<typeof setTimeout> | undefined
let basemapRetryTimer: ReturnType<typeof setTimeout> | undefined
const retriedBasemapTiles = new WeakSet<NonNullable<MapSourceDataEvent['tile']>>()
const pendingBasemapRetries = new Map<string, { z: number; x: number; y: number }>()
let map: MapLibreMap | null = null
let windMarker: Marker | null = null
const imageryBasemap = useImageryBasemap({
    map: () => map,
    replacedBaseLayers: () => baseStyle().layers.filter(layer => layer.id !== 'road_label').map(layer => layer.id),
    // Anchor inside the basemap. getStyle() omits the custom layers masking NDVI.
    beforeLayer: instance => instance.getLayer(buildingsLayerId)
        ? buildingsLayerId : firstLabelLayer(instance) ?? baseStyle().layers.at(-1)?.id,
})
const { mode: basemapMode, imagery, error: basemapError, select: selectBasemap } = imageryBasemap
let ready = false
let addressMarkers: Marker[] = []
let renderedAddressGroup: AddressSearchPreview['groups'][number] | undefined
let poiMarkers: Marker[] = []
let radiusChangeMarkers: Marker[] = []
let stationMarkers: Marker[] = []
let pinMarker: Marker | null = null
let pendingMarker: Marker | null = null
let radiusLabel: Marker | null = null
let resizeObserver: ResizeObserver | null = null
let statusTimer: ReturnType<typeof setTimeout> | null = null
let markerSyncBusy = false
let markerSyncQueued = false
let rasterSourceRef: Partial<Record<SatelliteLayerKey, SatelliteRasterSource>> | null = null
const rasterError = ref(false)
const rasterLayers: Record<SatelliteLayerKey, { source: string; layer: string }> = {
    'true-color': { source: '', layer: 'pa-satellite-true-color-raster' },
    ndvi: { source: '', layer: 'pa-satellite-ndvi-raster' },
}
let rasterGeneration = 0

setWorkerUrl(workerUrl)

function circlePoint(center: AnalysisPoint, radiusM: number, bearingDeg: number): AnalysisPoint {
    const earth = 6378137
    const lat1 = center.lat * Math.PI / 180
    const lon1 = center.lon * Math.PI / 180
    const bearing = bearingDeg * Math.PI / 180
    const distance = radiusM / earth
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(distance) + Math.cos(lat1) * Math.sin(distance) * Math.cos(bearing))
    const lon2 = lon1 + Math.atan2(Math.sin(bearing) * Math.sin(distance) * Math.cos(lat1), Math.cos(distance) - Math.sin(lat1) * Math.sin(lat2))
    return { lon: lon2 * 180 / Math.PI, lat: lat2 * 180 / Math.PI }
}

function radiusCoordinates(): [number, number][] {
    return (props.analysisArea?.coordinates[0] ?? []).map(p => [p[0]!, p[1]!] as [number, number])
}
function analysisFeature(): Feature<Polygon> | FeatureCollection {
    return props.analysisArea
        ? { type: 'Feature', properties: {}, geometry: props.analysisArea } : { type: 'FeatureCollection', features: [] }
}

function addLayers() {
    if (!map || map.getSource('pa-radius')) return
    map.addSource(serviceBoundarySourceId, { type: 'geojson', data: serviceBoundaryUrl, tolerance: 0 })
    const boundaryPaint = [
        { 'line-color': '#241e27', 'line-width': 5 },
        { 'line-color': '#ffd43b', 'line-width': 2.5 },
    ]
    for (const [index, id] of serviceBoundaryLayers.entries()) {
        map.addLayer({
            id, type: 'line', source: serviceBoundarySourceId,
            layout: { 'line-join': 'round', visibility: props.showServiceBoundary ? 'visible' : 'none' },
            paint: boundaryPaint[index],
        })
    }
    map.addSource('pa-address-preview', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-address-fill', type: 'fill', source: 'pa-address-preview', filter: ['==', '$type', 'Polygon'],
        paint: { 'fill-color': ['case', ['get', 'highlighted'], '#d18c24', '#387d91'], 'fill-opacity': ['case', ['get', 'highlighted'], .5, .18] } })
    map.addLayer({ id: 'pa-address-outline', type: 'line', source: 'pa-address-preview', filter: ['==', '$type', 'Polygon'],
        paint: { 'line-color': ['case', ['get', 'highlighted'], '#925b05', '#387d91'], 'line-width': ['case', ['get', 'highlighted'], 4, 2] } })
    map.addLayer({ id: 'pa-address-point', type: 'circle', source: 'pa-address-preview', filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': ['case', ['get', 'highlighted'], '#d18c24', '#387d91'], 'circle-radius': 9, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
    map.addSource('pa-poi', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-poi-fill', type: 'fill', source: 'pa-poi', paint: {
        'fill-color': ['get', 'color'], 'fill-opacity': ['case', ['get', 'selected'], .28, .08],
    } })
    map.addLayer({ id: 'pa-poi-outline', type: 'line', source: 'pa-poi', paint: {
        'line-color': ['get', 'color'], 'line-opacity': ['case', ['get', 'selected'], 1, .45],
        'line-width': ['case', ['get', 'selected'], 3, 1],
    } })
    map.addSource('pa-draft-radius', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addSource('pa-wind-station', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-wind-station-casing', type: 'line', source: 'pa-wind-station',
        paint: { 'line-color': '#f6f8f7', 'line-width': 3, 'line-opacity': .88 } })
    map.addLayer({ id: 'pa-wind-station-line', type: 'line', source: 'pa-wind-station',
        paint: { 'line-color': '#515d58', 'line-width': 1.5, 'line-dasharray': [2, 2.5] } })
    map.addLayer({ id: 'pa-draft-radius-fill', type: 'fill', source: 'pa-draft-radius',
        paint: { 'fill-color': '#b86a18', 'fill-opacity': .1 } })
    map.addLayer({ id: 'pa-draft-radius-line', type: 'line', source: 'pa-draft-radius',
        paint: { 'line-color': '#9a5515', 'line-width': 2, 'line-dasharray': [3, 2] } })
    map.addSource('pa-radius', { type: 'geojson', data: analysisFeature() })
    map.addLayer({
        id: 'pa-radius-fill',
        type: 'fill',
        source: 'pa-radius',
        paint: { 'fill-color': '#2d6450', 'fill-opacity': 0.045 },
    })
    map.addLayer({
        id: 'pa-radius-casing',
        type: 'line',
        source: 'pa-radius',
        paint: { 'line-color': '#fff', 'line-width': 3 },
    })
    map.addLayer({
        id: 'pa-radius-line',
        type: 'line',
        source: 'pa-radius',
        paint: { 'line-color': '#245b45', 'line-width': 1.5, 'line-dasharray': [5, 3] },
    })
    map.addSource('pa-previous-radius', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-previous-radius-line', type: 'line', source: 'pa-previous-radius',
        paint: { 'line-color': '#626b72', 'line-width': 2, 'line-dasharray': [2, 3] } })
}

function setVisibility(id: string, visible: boolean) {
    if (map?.getLayer(id)) map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none')
}

const layerFillGroups: Record<AnalysisLayer, string[]> = {
    objects: ['pa-poi-fill', 'pa-poi-outline'],
    satellite: ['pa-satellite-clip-start', 'pa-satellite-true-color-raster', 'pa-satellite-ndvi-raster', 'pa-satellite-clip-end'],
    stations: [],
    radius: ['pa-radius-fill', 'pa-radius-casing', 'pa-radius-line', 'pa-previous-radius-line'],
}

function applyMarkerOrder() {
    const rank = (key: AnalysisLayer) => {
        const index = props.layerOrder.indexOf(key)
        return index < 0 ? 0 : props.layerOrder.length - index
    }
    for (const marker of poiMarkers) {
        const id = marker.getElement().dataset.poiId
        marker.getElement().style.zIndex = String(id === props.selectedPoi ? 80 : id === props.highlightedPoi ? 79 : 20 + rank('objects'))
    }
    for (const marker of stationMarkers) {
        const element = marker.getElement()
        element.style.zIndex = String(element.dataset.stationId === props.selectedStation ? 78 : 20 + rank('stations'))
    }
}

function applyLayerOrder() {
    if (!map || !ready) return
    const ordered = props.layerOrder.filter(key => layerFillGroups[key].length)
    // Layer keys are listed top-to-bottom; MapLibre moveLayer appends on top.
    for (const key of [...ordered].reverse()) {
        for (const id of layerFillGroups[key]) {
            if (map.getLayer(id)) map.moveLayer(id)
        }
    }
    for (const id of [...serviceBoundaryLayers, 'pa-address-fill', 'pa-address-outline', 'pa-address-point']) {
        if (map.getLayer(id)) map.moveLayer(id)
    }
    applyMarkerOrder()
    map.triggerRepaint()
}

function syncPoiGeometry() {
    if (!map || !ready) return
    const features: Feature[] = props.pois.filter(p => p.geometry && p.geometry.type !== 'Point'
        && (!poiCategory.value || p.category === poiCategory.value))
        .map(p => ({
            type: 'Feature',
            properties: { id: p.id, selected: p.id === props.selectedPoi || p.id === props.highlightedPoi, color: categoryMeta[p.category].color },
            geometry: p.geometry!,
        }))
    ;(map.getSource('pa-poi') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
    setVisibility('pa-poi-fill', props.showObjects)
    setVisibility('pa-poi-outline', props.showObjects)
}

function removeSatelliteRaster(key: SatelliteLayerKey) {
    if (!map) return
    const { source, layer } = rasterLayers[key]
    if (map.getLayer(layer)) map.removeLayer(layer)
    if (source && map.getSource(source)) map.removeSource(source)
    rasterLayers[key].source = ''
}
function syncSatelliteRasters() {
    if (!map || !ready) return
    if (props.satelliteLayers !== rasterSourceRef) {
        rasterSourceRef = props.satelliteLayers
        rasterGeneration++
        for (const key of Object.keys(rasterLayers) as SatelliteLayerKey[]) removeSatelliteRaster(key)
        rasterError.value = false
        for (const key of Object.keys(rasterLayers) as SatelliteLayerKey[]) {
            const descriptor = props.satelliteLayers?.[key]
            if (!descriptor) continue
            const layer = rasterLayers[key].layer
            const source = `pa-satellite-${key}-${rasterGeneration}`
            rasterLayers[key].source = source
            map.addSource(source, {
                type: 'raster', tiles: descriptor.tiles, bounds: descriptor.bounds, tileSize: descriptor.tileSize,
                minzoom: descriptor.minzoom, maxzoom: descriptor.maxzoom, scheme: descriptor.scheme,
                attribution: descriptor.attribution,
            })
            map.addLayer({
                id: layer, type: 'raster', source,
                paint: { 'raster-opacity': Math.max(0, Math.min(1, props.satelliteOpacity)), 'raster-fade-duration': 0 },
            })
        }
    }
    const active = props.satelliteMode === 'ndvi' ? 'ndvi' : 'true-color'
    for (const key of Object.keys(rasterLayers) as SatelliteLayerKey[]) {
        const { layer } = rasterLayers[key]
        if (!map.getLayer(layer)) continue
        setVisibility(layer, props.showSatellite && active === key)
        map.setPaintProperty(layer, 'raster-opacity', Math.max(0, Math.min(1, props.satelliteOpacity)))
    }
    applyLayerOrder()
}

function syncLayers() {
    if (!map || !ready) return
    const radiusSource = map.getSource('pa-radius') as GeoJSONSource | undefined
    syncPoiGeometry()
    radiusSource?.setData(analysisFeature())
    for (const id of layerFillGroups.radius) setVisibility(id, props.showRadius && !!props.analysisArea)
    for (const id of ['pa-radius-casing', 'pa-radius-line']) {
        if (map.getLayer(id)) map.setPaintProperty(id, 'line-opacity', props.geometryStale ? .62 : 1)
    }
    syncSatelliteRasters()
    map.triggerRepaint()
    applyLayerOrder()
}

function syncDraftRadius() {
    const geometry = props.draftArea
    const source = map?.getSource('pa-draft-radius') as GeoJSONSource | undefined
    source?.setData(geometry ? { type: 'Feature', properties: {}, geometry } : { type: 'FeatureCollection', features: [] })
}

function mapKeydown(event: KeyboardEvent) {
    if (!props.pickMode && !props.moveMode && !props.draftMode) return
    const target = event.target
    if (target instanceof HTMLElement && target.closest('button')) return
    if (event.key === 'Enter' && (props.pickMode || props.moveMode)) {
        const center = map?.getCenter()
        if (!center) return
        event.preventDefault()
        event.stopPropagation()
        const point = { lon: center.lng, lat: center.lat }
        if (props.moveMode) emit('drag-point', point)
        else emit('select-point', point)
    } else if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        emit('cancel-pick')
    }
}

function markerElement(className: string, label: string): HTMLDivElement {
    const element = document.createElement('div')
    element.className = className
    element.title = label
    element.setAttribute('aria-label', label)
    return element
}

function poiMarkerElement(poi: (typeof props.pois)[number], label: string): HTMLButtonElement {
    const element = document.createElement('button')
    element.type = 'button'
    element.className = `pa-map-marker pa-map-marker--${poi.category}${poi.id === props.selectedPoi ? ' is-selected' : ''}`
    element.title = label
    element.setAttribute('aria-label', label)
    element.setAttribute('aria-pressed', String(poi.id === props.selectedPoi))
    element.dataset.poiId = poi.id
    element.style.backgroundColor = categoryMeta[poi.category].color
    element.addEventListener('click', event => {
        event.stopPropagation()
        emit('select-poi', poi.id)
    })
    element.addEventListener('pointerenter', () => emit('highlight-poi', poi.id, 'pointer'))
    element.addEventListener('pointerleave', () => emit('highlight-poi', null, 'pointer'))
    element.addEventListener('focus', () => emit('highlight-poi', poi.id, 'focus'))
    element.addEventListener('blur', () => emit('highlight-poi', null, 'focus'))
    render(h(categoryIcons[poi.category], { size: 16, 'stroke-width': 2.2, 'aria-hidden': 'true' }), element)
    const number = document.createElement('span')
    number.className = 'pa-map-marker__number'
    number.setAttribute('aria-hidden', 'true')
    element.append(number)
    return element
}

function syncPoiSelection() {
    for (const marker of poiMarkers) {
        const element = marker.getElement() as HTMLButtonElement
        const id = element.dataset.poiId!
        const selected = id === props.selectedPoi
        const number = props.poiNumbers.get(id)
        const badge = element.querySelector<HTMLElement>('.pa-map-marker__number')!
        badge.hidden = number === undefined
        badge.textContent = number === undefined ? '' : String(number)
        if (number === undefined) element.removeAttribute('aria-description')
        else element.setAttribute('aria-description', `Номер ${number} в списке`)
        element.classList.toggle('is-highlighted', id === props.highlightedPoi)
        element.classList.toggle('is-selected', selected)
        element.classList.toggle('is-radius-added', addedRadiusPoiIds.value.has(id))
        element.setAttribute('aria-pressed', String(selected))
    }
    applyMarkerOrder()
}

function clearMarkers(markers: Marker[]) {
    for (const marker of markers) {
        render(null, marker.getElement())
        marker.remove()
    }
}

function syncRadiusComparison() {
    const instance = map
    if (!instance || !ready) return
    const comparison = props.radiusComparison
    const source = instance.getSource('pa-previous-radius') as GeoJSONSource | undefined
    source?.setData(comparison ? { type: 'Feature', properties: {}, geometry: comparison.previous.analysis_area }
        : { type: 'FeatureCollection', features: [] })
    clearMarkers(radiusChangeMarkers)
    radiusChangeMarkers = []
    for (const row of comparison?.categories ?? []) {
        for (const change of ['added', 'removed'] as const) {
            for (const poi of row[change]) {
                const element = document.createElement('div')
                element.className = `pa-radius-change-marker is-${change}`
                element.dataset.poiId = poi.id
                element.setAttribute('aria-hidden', 'true')
                if (change === 'removed') render(h(categoryIcons[poi.category], { size: 14 }), element)
                const sign = document.createElement('span')
                sign.textContent = change === 'added' ? '+' : '−'
                element.append(sign)
                radiusChangeMarkers.push(new Marker({ element }).setLngLat([poi.point.lon, poi.point.lat]).addTo(instance))
            }
        }
    }
    syncPoiSelection()
}

function syncVisibleMarkers() {
    const instance = map
    if (!instance || !container.value) return
    const { clientWidth: width, clientHeight: height } = container.value
    const visibleHeight = height - (props.coveredBottom ?? 0)
    const inViewport = (marker: Marker) => {
        const { x, y } = instance.project(marker.getLngLat())
        const visible = x >= 0 && x <= width && y >= 0 && y <= visibleHeight
        // Buttons behind the mobile sheet must not receive sequential keyboard focus.
        marker.getElement().tabIndex = props.coveredBottom && !visible ? -1 : 0
        return visible
    }
    visibleStationIds.value = stationMarkers.filter(inViewport).map(marker => marker.getElement().dataset.stationId!)
    visiblePoiIds.value = poiMarkers.filter(inViewport).map(marker => marker.getElement().dataset.poiId!)
}

watch(() => props.coveredBottom, syncVisibleMarkers)

function clipPoiMarkers() {
    // Selection belongs to the server's full geometry, not the label position.
    for (const marker of poiMarkers) marker.getElement().style.display = ''
}

function syncStationHourLabels() {
    for (const marker of stationMarkers) {
        const element = marker.getElement()
        const caption = element.querySelector<HTMLElement>('.pa-map-station__hour')!
        const row = props.airHourRows?.get(element.dataset.stationId!)
        const reading = row ? airReadingLabel(row) : ''
        caption.hidden = !row
        caption.textContent = row?.missing_reason === 'SOURCE_ROW_MISSING' ? '—'
            : row?.missing_reason === 'SOURCE_VALUE_NULL_OR_ABSENT' ? '∅' : reading
        element.setAttribute('aria-label', row
            ? `${element.dataset.stationName} · PM2,5 · ${reading}${row.value === null ? '' : ' мкг/м³'}`
            : `${element.dataset.stationName} · Местоположение по данным источника`)
    }
}

function syncPoiMarkers() {
    const instance = map
    if (!instance || !ready) return
    clearMarkers(poiMarkers)
    poiMarkers = []
    if (props.showObjects) {
        const filter = poiCategory.value
        for (const poi of props.pois) {
            if (filter && poi.category !== filter) continue
            const element = poiMarkerElement(
                poi,
                props.poiDistancesKnown ? `${poi.name} · ${poi.distance_m} м по прямой` : `${poi.name} · демонстрационный объект`,
            )
            poiMarkers.push(new Marker({ element }).setLngLat([poi.lon, poi.lat]).addTo(instance))
        }
    }
    clipPoiMarkers()
    syncPoiSelection()
    syncVisibleMarkers()
}

function syncMarkers() {
    if (!map || !ready) return
    // A style-load callback and a Vue prop update can both request this synchronously.
    if (markerSyncBusy) {
        markerSyncQueued = true
        return
    }
    markerSyncBusy = true
    try {
        do {
            markerSyncQueued = false
            syncMarkersNow()
        } while (markerSyncQueued)
    } finally {
        markerSyncBusy = false
    }
}

function syncWind() {
    const instance = map
    const source = instance?.getSource<GeoJSONSource>('pa-wind-station')
    if (!instance || !source) return
    const link = props.windStationLine
    source.setData(link ? {
        type: 'LineString',
        coordinates: [[link.place.lon, link.place.lat], [link.station.lon, link.station.lat]],
    } : { type: 'FeatureCollection', features: [] })
    const arrow = props.windArrow
    if (!arrow) {
        windMarker?.remove()
        windMarker = null
        return
    }
    if (!windMarker) {
        const element = document.createElement('button')
        element.type = 'button'
        element.className = 'pa-map-wind-arrow'
        element.setAttribute('aria-label', 'Текущий ветер в Красноярске')
        element.setAttribute('aria-controls', 'pa-wind-summary')
        render(h(ArrowUp, { size: 22, 'stroke-width': 2.8, 'aria-hidden': 'true' }), element)
        element.addEventListener('click', event => {
            event.stopPropagation()
            emit('open-wind')
        })
        windMarker = new Marker({ element, rotationAlignment: 'map', pitchAlignment: 'viewport' })
            .setLngLat([arrow.reference.lon, arrow.reference.lat]).addTo(instance)
    }
    const element = windMarker.getElement()
    element.title = arrow.label
    element.setAttribute('aria-description', arrow.label)
    windMarker.setLngLat([arrow.reference.lon, arrow.reference.lat]).setRotation((arrow.direction + 180) % 360)
}

function syncMarkersNow() {
    const instance = map
    if (!instance) return
    clearMarkers(stationMarkers)
    stationMarkers = []
    pinMarker?.remove()
    pinMarker = null
    pendingMarker?.remove()
    pendingMarker = null
    radiusLabel?.remove()
    radiusLabel = null

    if (props.showStations) {
        for (const station of stations.value) {
            const element = document.createElement('button')
            element.type = 'button'
            element.className = `pa-map-station${station.id === props.selectedStation ? ' is-selected' : ''}`
            render(h(RadioTower, { size: 15, class: 'pa-map-station__icon', 'aria-hidden': 'true' }), element)
            const caption = document.createElement('span')
            caption.className = 'pa-map-station__hour'
            caption.setAttribute('aria-hidden', 'true')
            element.append(caption)
            if (station.id === props.selectedStation) {
                const name = document.createElement('span')
                name.className = 'pa-map-station__name'
                name.textContent = station.name
                name.setAttribute('aria-hidden', 'true')
                element.append(name)
            }
            element.setAttribute('aria-pressed', String(station.id === props.selectedStation))
            element.addEventListener('click', event => {
                event.stopPropagation()
                emit('select-station', station.id)
            })
            element.dataset.stationId = station.id
            element.dataset.stationName = station.name
            stationMarkers.push(new Marker({ element, anchor: 'center' }).setLngLat([station.lon, station.lat]).addTo(instance))
        }
    }

    syncStationHourLabels()
    syncVisibleMarkers()

    const pinElement = document.createElement('div')
    pinElement.className = 'pa-map-pin'
    pinElement.innerHTML = '<span class="pa-map-pin__pulse"></span><span class="pa-map-pin__dot"></span>'
    if (props.showPlacePin) pinMarker = new Marker({ element: pinElement, anchor: 'center' }).setLngLat([props.center.lon, props.center.lat]).addTo(instance)

    if (props.pendingPoint) {
        const pendingElement = document.createElement('div')
        pendingElement.className = `pa-map-pending${props.moveMode ? ' is-moving' : ''}`
        if (props.pendingDraggable) {
            pendingElement.title = 'Перетащите маркер'
            pendingElement.dataset.draggable = 'true'
        }
        pendingMarker = new Marker({ element: pendingElement, anchor: 'center', draggable: props.pendingDraggable })
            .setLngLat([props.pendingPoint.lon, props.pendingPoint.lat]).addTo(instance)
        if (props.pendingDraggable) pendingMarker.on('dragend', () => {
            const p = pendingMarker?.getLngLat()
            if (p) emit('drag-point', { lon: p.lng, lat: p.lat })
        })
    }

    if (props.showRadius && !!props.analysisArea) {
        const anchor = circlePoint(props.center, props.radius, 42)
        const label = markerElement('pa-map-radius-label', `Радиус анализа ${props.radius} метров`)
        label.textContent = `${props.radius} м${props.geometryStale ? ' · предыдущий' : ''}`
        radiusLabel = new Marker({ element: label }).setLngLat([anchor.lon, anchor.lat]).addTo(instance)
    }
    applyMarkerOrder()
}

function syncAddressPreview() {
    if (!map || !ready) return
    const state = props.addressPreview
    const source = map.getSource('pa-address-preview') as GeoJSONSource | undefined
    source?.setData(state ? addressFeatures(state) : { type: 'FeatureCollection', features: [] })
    const group = state?.groups[0]
    if (renderedAddressGroup !== group) {
        renderedAddressGroup = group
        clearMarkers(addressMarkers)
        addressMarkers = []
        const objects = group?.objects ?? []
        for (const [index, object] of objects.entries()) {
            const element = document.createElement('button')
            element.type = 'button'
            element.className = objects.length === 1 ? 'pa-address-marker pa-address-marker--single' : 'pa-address-marker'
            if (objects.length > 1) element.textContent = String(index + 1)
            element.dataset.addressId = object.id
            const label = state?.labels.get(object.id) ?? ''
            element.setAttribute('aria-label', `${label} · на карте`)
            element.title = label
            element.addEventListener('pointerdown', event => event.preventDefault())
            element.addEventListener('pointerenter', () => emit('highlight-address', object.id, 'pointer'))
            element.addEventListener('pointerleave', () => emit('highlight-address', null, 'pointer'))
            element.addEventListener('focus', () => emit('highlight-address', object.id, 'focus'))
            element.addEventListener('blur', () => emit('highlight-address', null, 'focus'))
            element.addEventListener('click', event => { event.stopPropagation(); emit('select-address', object.id) })
            addressMarkers.push(new Marker({ element }).setLngLat([object.lon, object.lat]).addTo(map))
        }
        spaceAddressMarkers()
    }
    for (const marker of addressMarkers) {
        const element = marker.getElement()
        const highlighted = element.dataset.addressId === state?.highlightedId
        element.classList.toggle('is-highlighted', highlighted)
    }
}

function spaceAddressMarkers() {
    if (!map || !addressMarkers.length) return
    const occupied: { x: number; y: number }[] = []
    const spacing = 36
    for (const marker of addressMarkers) {
        const point = map.project(marker.getLngLat())
        const available = (x: number, y: number) =>
            occupied.every(other => Math.abs(other.x - point.x - x) >= spacing || Math.abs(other.y - point.y - y) >= spacing)
        // Keep each marker anchored to the API point. Move only the numbered button
        // in screen pixels when a previous button would cover it.
        let x = 0, y = 0
        for (let step = spacing; !available(x, y); step += spacing) {
            const offsets: [number, number][] = [[step, 0], [-step, 0], [0, -step], [0, step],
                [step, -step], [-step, -step], [step, step], [-step, step]]
            const offset = offsets.find(([dx, dy]) => available(dx, dy))
            if (offset) [x, y] = offset
        }
        occupied.push({ x: point.x + x, y: point.y + y })
        marker.setOffset([x, y])
        const style = marker.getElement().style
        style.setProperty('--pa-address-leader', `${Math.max(0, Math.hypot(x, y) - 15)}px`)
        style.setProperty('--pa-address-leader-rotation', `${Math.atan2(-y, -x)}rad`)
    }
}

function fitContext() {
    if (!props.draftMode && !props.moveMode) fitMapBounds(false)
}

function fitStation(point: AnalysisPoint) {
    fitMapBounds(false, point)
}

function keepStationClearOfWind() {
    if (!props.stationContext) return
    const marker = stationMarkers.find(item => item.getElement().dataset.stationId === props.selectedStation)?.getElement()
    const card = container.value?.closest('.pa-map-shell')?.querySelector('.pa-wind--map')
    if (!marker || !card) return
    const cardBounds = card.getBoundingClientRect()
    const label = marker.querySelector('.pa-map-station__name')
    if ([marker, label].some(element => {
        if (!element) return false
        const bounds = element.getBoundingClientRect()
        return bounds.right > cardBounds.left && bounds.left < cardBounds.right
            && bounds.bottom > cardBounds.top && bounds.top < cardBounds.bottom
    })) fitStation(props.stationContext)
}

function fitMapBounds(focusPlace: boolean, station = props.stationContext) {
    if (!map || !ready || !container.value) return
    const bounds = new LngLatBounds()
    const previewBounds = !focusPlace && props.addressPreview?.groups[0]?.bounds
    if (previewBounds) {
        bounds.extend([previewBounds[0], previewBounds[1]])
        bounds.extend([previewBounds[2], previewBounds[3]])
    } else if (props.analysisBounds) {
        bounds.extend([props.analysisBounds[0], props.analysisBounds[1]])
        bounds.extend([props.analysisBounds[2], props.analysisBounds[3]])
    } else {
        return
    }
    const stationInFrame = !focusPlace && !previewBounds ? station : null
    if (stationInFrame) {
        bounds.extend([stationInFrame.lon, stationInFrame.lat])
    }
    const padding = contextPadding(Boolean(stationInFrame))
    if (padding) map.fitBounds(bounds, { padding, maxZoom: previewBounds ? 16.5 : 15.15, duration: 0 })
}

function contextPadding(frameStation = false) {
    const area = container.value?.getBoundingClientRect()
    if (!area?.width || !area.height) return null
    const shell = container.value?.closest('.pa-map-shell')
    const menu = Array.from(shell?.querySelectorAll<HTMLElement>('.pa-map-popover') ?? []).find(item => item.clientWidth)
    const stacked = window.matchMedia('(max-width: 820px)').matches
    const draftCardWidth = !stacked && props.draftMode ? shell?.querySelector('.pa-point-card')?.clientWidth ?? 0 : 0
    const bottom = cameraBottomInset(area.height)
    const zoomBottom = frameStation ? shell?.querySelector('.pa-map-zoom')?.getBoundingClientRect().bottom : undefined
    const windWidth = frameStation ? shell?.querySelector('.pa-wind--map')?.getBoundingClientRect().width ?? 0 : 0
    // Leave room for the station badge below the floating zoom buttons.
    const top = Math.max(stacked ? 24 : 32, zoomBottom === undefined ? 0 : zoomBottom - area.top + 22)
    return {
        top,
        left: stacked ? 16 : Math.max(32, Math.min(draftCardWidth + 24, area.width * .38)),
        bottom: (stacked ? 16 : 32) + bottom,
        right: stacked ? 60 : Math.min(Math.max((menu?.clientWidth ?? 0) + 32, windWidth ? windWidth + 48 : 0), area.width - 120),
    }
}

function cameraBottomInset(height: number) {
    // At full height keep the scene framed for the next useful view of the map.
    const inset = props.bottomInset?.() ?? 0
    const limit = props.draftMode || props.moveMode ? height : Math.max(224, height * .55)
    return Math.min(inset, limit, height * .72)
}

function fitDraftArea() {
    if (!map || !props.draftMode) return false
    const padding = contextPadding()
    const ring = props.draftArea?.coordinates[0]
    if (!padding || !ring?.length) return false
    const bounds = new LngLatBounds()
    for (const [lon, lat] of ring) bounds.extend([lon!, lat!])
    map.fitBounds(bounds, { padding, maxZoom: 15.15, duration: 0 })
    return true
}

function fitRadiusComparison() {
    const previous = props.radiusComparison?.previous
    if (!map || !previous) return
    if (previous.radius_m <= props.radius) { fitContext(); return }
    const padding = contextPadding()
    if (!padding) return
    const [west, south, east, north] = previous.analysis_bounds
    map.fitBounds(new LngLatBounds([west, south], [east, north]), { padding, maxZoom: 15.15, duration: 0 })
}

function baseStyle(): StyleSpecification {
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

function firstLabelLayer(instance: MapLibreMap) {
    return instance.getStyle().layers.find(layer => layer.type === 'symbol' && layer.layout?.['text-field'])?.id
}

function buildingsVisibility(instance: MapLibreMap) {
    // Use camera zoom because terrain can adjust the rendering zoom.
    return instance.getZoom() >= buildingsMinZoom ? 'visible' : 'none'
}

function syncBuildingsVisibility() {
    if (!map?.getLayer(buildingsLayerId)) return
    const visibility = buildingsVisibility(map)
    if (map.getLayoutProperty(buildingsLayerId, 'visibility') !== visibility) {
        map.setLayoutProperty(buildingsLayerId, 'visibility', visibility)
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
        layout: { visibility: buildingsVisibility(instance) },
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

function clearTerrainLoadTimer() {
    clearTimeout(terrainLoadTimer)
    terrainLoadTimer = undefined
}

function setTerrainMode(enabled: boolean) {
    if (!map || !ready || terrainEnabled.value === enabled) return
    map.stop()
    const center = map.getCenter()
    const zoom = map.getZoom()
    const bearing = map.getBearing()

    terrainError.value = false
    terrainEnabled.value = enabled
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
        addBuildingsLayer(map)
        const initialPlace = props.center
        const initialBounds = props.analysisBounds
        terrainLoadTimer = setTimeout(() => {
            setTerrainMode(false)
            if (props.center === initialPlace && props.analysisBounds === initialBounds) {
                map?.jumpTo({ center, zoom, bearing })
            }
            terrainError.value = true
        }, 8000)
        const placeCenter = props.showPlacePin && !props.addressPreview && !props.pendingPoint
        map.jumpTo({ center: placeCenter ? [props.center.lon, props.center.lat] : center, zoom, pitch: 55 })
        if (placeCenter && props.analysisBounds) fitMapBounds(true)
    } else {
        if (map.getLayer(buildingsLayerId)) map.removeLayer(buildingsLayerId)
        map.setTerrain(null)
        map.removeSource(terrainSourceId)
        map.jumpTo({ center, zoom, pitch: 0 })
        map.setMaxPitch(0)
    }
}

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
        map?.refreshTiles(vectorBasemapSourceId, tiles)
    }, 750)
}

function initMap() {
    if (!container.value || map) return
    map = new MapLibreMap({
        container: container.value,
        style: themedBasemap(baseStyle(), theme.value),
        center: [props.center.lon, props.center.lat],
        zoom: 15.15,
        pitch: 0,
        maxPitch: 0,
        bearing: 0,
        attributionControl: { compact: false },
        locale: { 'ScaleControl.Meters': 'м', 'ScaleControl.Kilometers': 'км' },
    })
    statusTimer = setTimeout(() => {
        if (mapStatus.value === 'loading') {
            mapStatus.value = 'error'
            mapStatusText.value = 'Не удалось загрузить подложку. Проверьте сеть и повторите страницу.'
        }
    }, 8000)
    syncZoom()
    map.on('zoom', syncZoom)
    map.addControl(new ScaleControl({ maxWidth: 90, unit: 'metric' }), 'bottom-left')
    imageryAttributionTarget.value = container.value.querySelector('.maplibregl-ctrl-bottom-right')
    map.on('move', clipPoiMarkers)
    map.on('moveend', spaceAddressMarkers)
    map.on('moveend', syncVisibleMarkers)
    map.on('moveend', imageryBasemap.onMoveEnd)
    map.on('zoom', syncBuildingsVisibility)
    map.on('click', event => {
        if (props.moveMode) return
        if (!props.pickMode && props.addressPreview && map?.getLayer('pa-address-fill')) {
            const ids = new Set(map.queryRenderedFeatures(event.point, { layers: ['pa-address-fill', 'pa-address-point', 'pa-address-outline'] })
                .map(feature => feature.properties?.id as string))
            if (ids.size) {
                const [id] = ids
                if (ids.size === 1 && id) emit('select-address', id)
                return
            }
        }
        if (!props.pickMode && !props.addressPreview && map?.getLayer('pa-poi-fill')) {
            const feature = map.queryRenderedFeatures(event.point, { layers: ['pa-poi-fill'] })[0]
            if (typeof feature?.properties?.id === 'string') { emit('select-poi', feature.properties.id); return }
        }
        emit('select-point', { lon: event.lngLat.lng, lat: event.lngLat.lat })
    })
    map.on('style.load', () => {
        if (!map || ready) return
        ready = true
        if (statusTimer) { clearTimeout(statusTimer); statusTimer = null }
        mapStatus.value = 'ready'
        applyBasemapTheme(map, baseStyle(), theme.value)
        addLayers()
        syncDraftRadius()
        syncRadiusComparison()
        syncWind()
        for (const layer of satelliteClipLayers(() => ({ enabled: props.satelliteScope === 'circle' && props.showSatellite && !!props.satelliteLayers, area: props.analysisArea }))) map.addLayer(layer)
        syncLayers()
        syncPoiMarkers()
        syncMarkers()
        syncAddressPreview()
        fitContext()
    })
    map.on('sourcedata', event => {
        imageryBasemap.onSourceData(event)
        if (event.sourceId === terrainSourceId && event.tile?.dem) clearTerrainLoadTimer()
    })
    map.on('error', event => {
        const { sourceId, tile } = event as typeof event & Partial<Pick<MapSourceDataEvent, 'sourceId' | 'tile'>>
        imageryBasemap.onError({ sourceId })
        const status = (event.error as { status?: number }).status
        if (sourceId === vectorBasemapSourceId && tile && (status === undefined || status >= 500)) {
            retryBasemapTile(tile)
        }
        // Allow other DEM tiles to load. Only a failed initial load returns to 2D.
        if (sourceId === terrainSourceId) return
        const currentSources = new Set(Object.values(rasterLayers).map(value => value.source).filter(Boolean))
        const satelliteFailure = !!sourceId && currentSources.has(sourceId)
        if (satelliteFailure) {
            rasterError.value = true
            return
        }
        if (mapStatus.value === 'ready') return
        mapStatus.value = 'error'
        mapStatusText.value = event?.error?.message || 'Подложка карты недоступна.'
    })
    if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
            map?.resize()
            fitContext()
            syncVisibleMarkers()
        })
        resizeObserver.observe(container.value)
    }
}

watch(() => props.draftArea, syncDraftRadius)
watch(() => props.radiusComparison, syncRadiusComparison)
watch([() => props.windArrow, () => props.windStationLine], syncWind)

watch(theme, value => {
    if (!map || !ready) return
    applyBasemapTheme(map, baseStyle(), value)
    if (map.getLayer(buildingsLayerId)) map.setPaintProperty(buildingsLayerId, 'fill-extrusion-color', buildingsColors[value])
    map.triggerRepaint()
})

watch([() => props.center.lon, () => props.center.lat], () => {
    map?.jumpTo({ center: [props.center.lon, props.center.lat] })
    syncLayers()
    syncMarkers()
    fitContext()
})

watch([() => props.pendingPoint, () => props.draftArea], ([p], [previous]) => {
    if (!p || !props.pendingDraggable || !map) return
    if (fitDraftArea() || p === previous) return
    map.easeTo({
        center: [p.lon, p.lat],
        zoom: props.pendingStreet ? Math.max(15, map.getZoom()) : map.getZoom(),
        offset: [0, -cameraBottomInset(container.value?.clientHeight ?? 0) / 2],
        duration: 0,
        padding: { top: 0, bottom: 0, left: 0, right: 0 },
    })
}, { flush: 'post' })

watch(() => props.radius, () => {
    syncLayers()
    syncMarkers()
    fitContext()
})

watch(() => props.addressPreview, (next, previous) => {
    syncAddressPreview()
    if ((next || !props.checkingSelection) && next?.groups[0] !== previous?.groups[0]) fitContext()
})

watch([
    () => props.analysisBounds?.[0], () => props.analysisBounds?.[1],
    () => props.analysisBounds?.[2], () => props.analysisBounds?.[3],
], fitContext)

watch([() => props.selectedPoi, () => props.highlightedPoi], () => {
    syncPoiGeometry()
    syncPoiSelection()
})
watch(() => props.poiNumbers, syncPoiSelection)
watch(() => props.airHourRows, syncStationHourLabels)
watch(() => props.layerOrder, () => applyLayerOrder(), { deep: true })
watch(() => props.showServiceBoundary, visible => {
    for (const id of serviceBoundaryLayers) setVisibility(id, visible)
})
watch(() => props.stationContext, point => {
    if (point) fitContext()
})

watch([poiCategory, () => props.showObjects, () => props.pois, () => props.poiDistancesKnown], () => {
    syncPoiGeometry()
    syncPoiMarkers()
})

watch(() => [props.showSatellite, props.satelliteMode, props.satelliteScope, props.satelliteOpacity, props.satelliteLayers], syncSatelliteRasters)

watch(
    () => [
        props.showPlacePin, props.geometryStale, props.showStations, props.showRadius,
        props.selectedStation, props.pendingPoint, props.pendingDraggable, props.analysisArea, props.stations,
    ],
    () => {
        syncLayers()
        syncMarkers()
    },
)

function syncZoom() {
    if (!map) return
    canZoomIn.value = map.getZoom() < map.getMaxZoom()
    canZoomOut.value = map.getZoom() > map.getMinZoom()
}

function zoomMap(step: 1 | -1) {
    if (step === 1) map?.zoomIn()
    else map?.zoomOut()
}

function centerPoi(id: string) {
    const marker = poiMarkers.find(item => item.getElement().dataset.poiId === id)
    if (marker) map?.easeTo({
        center: marker.getLngLat(),
        offset: [0, -cameraBottomInset(container.value?.clientHeight ?? 0) / 2],
        duration: 0,
    })
}

function focusMap() {
    container.value?.focus({ preventScroll: true })
}

function restorePendingPoint() {
    if (props.pendingPoint) pendingMarker?.setLngLat([props.pendingPoint.lon, props.pendingPoint.lat])
}

function showCity(point: AnalysisPoint) {
    map?.jumpTo({ center: [point.lon, point.lat], zoom: 12 })
    focusMap()
}

defineExpose({ focusMap, showCity, centerPoi, visibleStationIds, visiblePoiIds, restorePendingPoint, fitContext, fitStation, keepStationClearOfWind, fitDraftArea, fitRadiusComparison, mapReady, terrainEnabled, setTerrainMode, basemapMode, selectBasemap, canZoomIn, canZoomOut, zoomMap })

onMounted(initMap)
onBeforeUnmount(() => {
    imageryBasemap.dispose()
    clearTimeout(basemapRetryTimer)
    pendingBasemapRetries.clear()
    clearTerrainLoadTimer()
    clearMarkers(addressMarkers)
    clearMarkers(poiMarkers)
    clearMarkers(radiusChangeMarkers)
    clearMarkers(stationMarkers)
    pinMarker?.remove()
    pendingMarker?.remove()
    radiusLabel?.remove()
    windMarker?.remove()
    if (statusTimer) { clearTimeout(statusTimer); statusTimer = null }
    resizeObserver?.disconnect()
    resizeObserver = null
    map?.remove()
    map = null
    ready = false
})
</script>

<template>
    <div class="pa-map-host" :class="{ 'is-picking': pickMode, 'is-comparing-radii': radiusComparison }"
        :data-map-theme="theme" :data-layer-order="props.layerOrder.join(' ')">
        <div
            ref="container"
            class="pa-map"
            role="application"
            tabindex="0"
            :aria-label="pickMode ? 'Карта анализа места. Enter выбирает точку в центре, Escape отменяет выбор.' : 'Карта анализа места'"
            @keydown="mapKeydown"
        ></div>
        <Teleport v-if="basemapMode === 'satellite' && imagery && imageryAttributionTarget" :to="imageryAttributionTarget">
            <div class="maplibregl-ctrl pa-imagery-credit" aria-label="Источник спутниковой подложки">
                <img class="pa-imagery-credit__logo" :src="googleMapsLogo" alt="Google Maps">
                <span>{{ imagery.attribution }}</span>
            </div>
        </Teleport>
        <div v-if="$slots.selection || $slots['air-hour'] || rasterError || terrainError || basemapError" class="pa-map-notices"
            :class="{ 'has-air-hour': $slots['air-hour'], 'has-map-alert': $slots.selection || rasterError || terrainError || basemapError }">
            <slot name="selection" />
            <slot name="air-hour" />
            <p v-if="basemapError" class="pa-map-alert" role="alert">
                <TriangleAlert :size="16" aria-hidden="true" />
                <span>Спутниковая подложка недоступна. Показана обычная карта.</span>
                <button type="button" class="pa-outline" @click="selectBasemap(true)">Повторить</button>
            </p>
            <p v-if="terrainError" class="pa-map-alert" role="alert">
                <TriangleAlert :size="16" aria-hidden="true" />
                <span>Рельеф недоступен. Карта переключена в 2D.</span>
            </p>
            <p v-if="rasterError" class="pa-map-alert" role="alert">
                <TriangleAlert :size="16" aria-hidden="true" />
                <span>Не удалось загрузить изображение. Аналитика по кругу сохранена.</span>
                <button type="button" class="pa-outline" @click="emit('retry-satellite')">Повторить</button>
            </p>
        </div>
        <p v-if="mapStatus !== 'ready'" class="pa-map-status" role="status">{{ mapStatusText }}</p>
    </div>
</template>
