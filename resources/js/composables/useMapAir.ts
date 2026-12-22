import { computed, h, onBeforeUnmount, render, watch } from 'vue'
import { ArrowUp, RadioTower } from '@lucide/vue'
import { Marker, type GeoJSONSource, type Map as MapLibreMap } from 'maplibre-gl'
import type { StationLink } from '@/api/weather'
import type { AnalysisLayer, AnalysisPoint } from '@/place-analysis'
import type { AirObservation } from '@/types/placeAnalysis'
import { linkMarkerHighlight } from './useMarkerHighlight'
import { airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'
import { markerRank, useMapMarkerSet } from './useMapMarkerSet'

// EEA hourly PM2.5 bands, not the combined air quality index.
const pmBands = [
    [5, 'good', 'низкая'], [15, 'fair', 'умеренно низкая'],
    [50, 'moderate', 'умеренная'], [90, 'poor', 'высокая'],
    [140, 'very-poor', 'очень высокая'], [Infinity, 'extreme', 'крайне высокая'],
] as const

const pmColors = ['#08743b', '#537311', '#916600', '#b3400b', '#b11920', '#720524']

function stationColor(value: number) {
    const index = pmBands.findIndex(([max]) => value <= max)
    const next = pmColors[index + 1]
    if (!next) return pmColors[index]!
    const start = pmBands[index - 1]?.[0] ?? 0
    const weight = 100 * (value - start) / (pmBands[index]![0] - start)
    return `color-mix(in srgb, ${pmColors[index]}, ${next} ${weight}%)`
}

export type MapStation = AnalysisPoint & { id: string; name: string; distance_m?: number | null }

export interface AirOverlay {
    stations: MapStation[]
    showStations: boolean
    selectedStation: string | null
    comparisonStationIds: readonly string[]
    airHourRows: ReadonlyMap<string, AirObservation> | null
    windArrow: { reference: AnalysisPoint; direction: number; label: string } | null
    windStationLine: StationLink | null
    stationContext: AnalysisPoint | null
}

interface AirLayer {
    highlightedStation: string | null
    air: AirOverlay
    coveredBottom?: number
    layerOrder: readonly AnalysisLayer[]
}

export function useMapAir(readyMap: () => MapLibreMap | null, props: AirLayer, actions: {
    select: (id: string) => void
    highlight: (id: string | null, origin: 'pointer' | 'focus') => void
    openWind: () => void
}) {
    const { markers: stationMarkers, visibleIds: visibleStationIds, clear, project } = useMapMarkerSet('stationId')
    const comparedStationIds = computed(() => new Set(props.air.comparisonStationIds))
    let windMarker: Marker | null = null
    let markerSyncBusy = false
    let markerSyncQueued = false

    function orderStations() {
        const rank = markerRank(props.layerOrder, 'stations')
        for (const marker of stationMarkers) {
            const element = marker.getElement()
            const highlighted = element.dataset.stationId === props.highlightedStation
            element.classList.toggle('is-highlighted', highlighted)
            element.style.zIndex = String(element.classList.contains('is-selected') ? 78 : highlighted ? 77 : rank)
        }
    }

    function syncVisibleStations() {
        const instance = readyMap()
        if (instance) project(instance, props.coveredBottom)
    }

    function selectedStationElement() {
        return stationMarkers.find(item => item.getElement().dataset.stationId === props.air.selectedStation)?.getElement()
    }

    function clearWind() {
        if (!windMarker) return
        render(null, windMarker.getElement())
        windMarker.remove()
        windMarker = null
    }

    function syncStationHourLabels() {
        for (const marker of stationMarkers) {
            const element = marker.getElement()
            const caption = element.querySelector<HTMLElement>('.pa-map-station__hour')!
            const row = props.air.airHourRows?.get(element.dataset.stationId!)
            const reading = row ? airReadingLabel(row) : ''
            const value = row?.value
            const band = value != null && value >= 0 ? pmBands.find(([max]) => Math.round(value) <= max) : undefined
            element.dataset.pmBand = band?.[1] ?? 'unknown'
            if (band) element.style.setProperty('--station-color', stationColor(value!))
            else element.style.removeProperty('--station-color')
            element.title = band ? `PM2,5 · ${reading} мкг/м³ · ${band[2]} концентрация` : reading
            caption.hidden = !row
            caption.textContent = row?.missing_reason === 'SOURCE_ROW_MISSING' ? '—'
                : row?.missing_reason === 'SOURCE_VALUE_NULL_OR_ABSENT' ? '∅' : reading
            element.setAttribute('aria-label', row
                ? `${element.dataset.stationName} · PM2,5 · ${reading}${row.value === null ? '' : ' мкг/м³'}${band ? ' · ' + band[2] + ' концентрация' : ''}`
                : `На карте · ${element.dataset.stationName}`)
        }
    }

    function syncStationMarkers() {
        if (!readyMap()) return
        // A style-load callback and a Vue prop update can both request this synchronously.
        if (markerSyncBusy) {
            markerSyncQueued = true
            return
        }
        markerSyncBusy = true
        try {
            do {
                markerSyncQueued = false
                syncStationMarkersNow()
            } while (markerSyncQueued)
        } finally {
            markerSyncBusy = false
        }
    }

    function syncWind() {
        const instance = readyMap()
        const source = instance?.getSource<GeoJSONSource>('pa-wind-station')
        if (!instance || !source) return
        const link = props.air.windStationLine
        source.setData(link ? {
            type: 'LineString',
            coordinates: [[link.place.lon, link.place.lat], [link.station.lon, link.station.lat]],
        } : { type: 'FeatureCollection', features: [] })
        const arrow = props.air.windArrow
        if (!arrow) {
            clearWind()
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
                actions.openWind()
            })
            windMarker = new Marker({ element, rotationAlignment: 'map', pitchAlignment: 'viewport' })
                .setLngLat([arrow.reference.lon, arrow.reference.lat]).addTo(instance)
        }
        const element = windMarker.getElement()
        element.title = arrow.label
        element.setAttribute('aria-description', arrow.label)
        windMarker.setLngLat([arrow.reference.lon, arrow.reference.lat]).setRotation((arrow.direction + 180) % 360)
    }

    function syncStationMarkersNow() {
        const instance = readyMap()
        if (!instance) return
        clear()
        if (props.air.showStations) {
            for (const station of props.air.stations) {
                const element = document.createElement('button')
                element.type = 'button'
                const selected = comparedStationIds.value.size ? comparedStationIds.value.has(station.id) : station.id === props.air.selectedStation
                element.className = `pa-map-station${selected ? ' is-selected' : ''}`
                render(h(RadioTower, { size: 15, class: 'pa-map-station__icon', 'aria-hidden': 'true' }), element)
                const caption = document.createElement('span')
                caption.className = 'pa-map-station__hour'
                caption.setAttribute('aria-hidden', 'true')
                element.append(caption)
                if (selected) {
                    const name = document.createElement('span')
                    name.className = 'pa-map-station__name'
                    name.textContent = station.name
                    if (!comparedStationIds.value.size && station.distance_m !== undefined) {
                        const distance = airStationDistanceLabel(station.distance_m)
                        name.append(' · ', distance)
                        element.setAttribute('aria-description', distance)
                    }
                    name.setAttribute('aria-hidden', 'true')
                    element.append(name)
                }
                element.setAttribute('aria-pressed', String(selected))
                element.addEventListener('click', event => {
                    event.stopPropagation()
                    actions.select(station.id)
                })
                linkMarkerHighlight(element, station.id, actions.highlight)
                element.dataset.stationId = station.id
                element.dataset.stationName = station.name
                stationMarkers.push(new Marker({ element, anchor: 'center' }).setLngLat([station.lon, station.lat]).addTo(instance))
            }
        }

        syncStationHourLabels()
        syncVisibleStations()
        orderStations()
    }

    watch(() => props.highlightedStation, orderStations)
    watch(() => props.coveredBottom, syncVisibleStations)
    watch([() => props.air.windArrow, () => props.air.windStationLine], syncWind)
    watch(() => props.air.airHourRows, syncStationHourLabels)
    watch([() => props.air.showStations, () => props.air.selectedStation, () => props.air.stations, () => props.air.comparisonStationIds], syncStationMarkers)
    onBeforeUnmount(clearWind)

    return { visibleStationIds, syncVisibleStations, selectedStationElement, syncStationMarkers, syncWind, orderStations }
}

export function addWindLayers(map: MapLibreMap) {
    map.addSource('pa-wind-station', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-wind-station-casing', type: 'line', source: 'pa-wind-station',
        paint: { 'line-color': '#f6f8f7', 'line-width': 3, 'line-opacity': .88 } })
    map.addLayer({ id: 'pa-wind-station-line', type: 'line', source: 'pa-wind-station',
        paint: { 'line-color': '#515d58', 'line-width': 1.5, 'line-dasharray': [2, 2.5] } })
}
