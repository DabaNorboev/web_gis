import type { ComparisonOverlay } from './useMapComparison'
import type { MapDraft } from '@/place-analysis'
import { onBeforeUnmount, watch } from 'vue'
import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import type { AnalysisPoint } from '@/place-analysis'
import { markerElement } from './useMapComparison'

type PlaceMarkers = {
    center: AnalysisPoint
    showPlacePin: boolean
    comparison: ComparisonOverlay | null
    draft: Pick<MapDraft, 'pendingPoint' | 'pendingDraggable' | 'moveMode'>
    showRadius: boolean
    analysisArea: unknown
    radius: number
    geometryStale: boolean
}

// Visual label anchor only. The server provides the actual analysis contour.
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

export function useMapPlaceMarkers(readyMap: () => MapLibreMap | null, props: PlaceMarkers, drag: (point: AnalysisPoint) => void) {
    let pending: Marker | null = null
    const longitude = () => props.center.lon
    const latitude = () => props.center.lat
    const single = () => !props.comparison?.points.length

    const stopPin = watch([readyMap, longitude, latitude, single, () => props.showPlacePin],
        ([map, lon, lat, alone, visible], _, cleanup) => {
            if (!map || !alone || !visible) return
            const element = document.createElement('div')
            element.className = 'pa-map-pin'
            element.innerHTML = '<span class="pa-map-pin__pulse"></span><span class="pa-map-pin__dot"></span>'
            const marker = new Marker({ element, anchor: 'center' }).setLngLat([lon, lat]).addTo(map)
            cleanup(() => marker.remove())
        })

    const stopPending = watch([readyMap, () => props.draft.pendingPoint, () => props.draft.pendingDraggable, () => props.draft.moveMode],
        ([map, point, draggable, moving], _, cleanup) => {
            if (!map || !point) return
            const element = document.createElement('div')
            element.className = `pa-map-pending${moving ? ' is-moving' : ''}`
            if (draggable) {
                element.title = 'Перетащите маркер'
                element.dataset.draggable = 'true'
            }
            const marker = new Marker({ element, anchor: 'center', draggable }).setLngLat([point.lon, point.lat]).addTo(map)
            pending = marker
            if (draggable) marker.on('dragend', () => {
                if (pending !== marker) return
                const p = marker.getLngLat()
                drag({ lon: p.lng, lat: p.lat })
            })
            cleanup(() => {
                pending = null
                marker.remove()
            })
        })

    const stopLabel = watch([readyMap, longitude, latitude, single, () => props.showRadius && !!props.analysisArea,
        () => props.radius, () => props.geometryStale], ([map, lon, lat, alone, visible, radius, stale], _, cleanup) => {
        if (!map || !alone || !visible) return
        const anchor = circlePoint({ lon, lat }, radius, 42)
        const element = markerElement('pa-map-radius-label', `Радиус анализа ${radius} метров`)
        element.textContent = `${radius} м${stale ? ' · предыдущий' : ''}`
        const marker = new Marker({ element }).setLngLat([anchor.lon, anchor.lat]).addTo(map)
        cleanup(() => marker.remove())
    })

    function restorePendingPoint() {
        const point = props.draft.pendingPoint
        if (point) pending?.setLngLat([point.lon, point.lat])
    }

    onBeforeUnmount(() => {
        stopPin()
        stopPending()
        stopLabel()
    })
    return { restorePendingPoint }
}
