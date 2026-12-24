import { computed, h, render, watch } from 'vue'
import { RadioTower } from '@lucide/vue'
import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import type { AnalysisLayer, AnalysisPoint } from '@/place-analysis'
import type { AirObservation } from '@/types/placeAnalysis'
import { linkMarkerHighlight } from './useMarkerHighlight'
import { airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'
import { markerRank, useMapMarkerSet } from './useMapMarkerSet'

import { pmBands, stationColor } from '@/utils/airScale'

export type MapStation = AnalysisPoint & { id: string; name: string; distance_m?: number | null }

export interface AirOverlay {
    stations: MapStation[]
    showStations: boolean
    selectedStation: string | null
    comparisonStationIds: readonly string[]
    airHourRows: ReadonlyMap<string, AirObservation> | null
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
}) {
    const { markers: stationMarkers, visibleIds: visibleStationIds, clear, project } = useMapMarkerSet('stationId')
    const comparedStationIds = computed(() => new Set(props.air.comparisonStationIds))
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

    function syncStationHourLabels() {
        for (const marker of stationMarkers) {
            const element = marker.getElement()
            const caption = element.querySelector<HTMLElement>('.pa-map-station__hour')!
            const row = props.air.airHourRows?.get(element.dataset.stationId!)
            const reading = row ? airReadingLabel(row) : ''
            const value = row?.value
            const band = value != null && value >= 0 ? pmBands.find(([max]) => Math.round(value) <= max) : undefined
            element.dataset.pmBand = band?.[1] ?? 'unknown'
            element.style.setProperty('--station-color', stationColor(value) ?? '')
            // Black and white reach equal contrast near 107 µg/m³ on this gradient.
            element.style.setProperty('--station-ink', value != null && value > 107 ? 'white' : 'black')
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
    watch(() => props.air.airHourRows, syncStationHourLabels)
    watch([() => props.air.showStations, () => props.air.selectedStation, () => props.air.stations, () => props.air.comparisonStationIds], syncStationMarkers)

    return { visibleStationIds, syncVisibleStations, syncStationMarkers, orderStations }
}
