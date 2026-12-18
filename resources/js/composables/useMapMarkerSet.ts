import { onBeforeUnmount, shallowRef, render } from 'vue'
import type { Map as MapLibreMap, Marker } from 'maplibre-gl'
import type { AnalysisLayer } from '@/place-analysis'

export function markerRank(order: readonly AnalysisLayer[], layer: 'objects' | 'stations') {
    const index = order.indexOf(layer)
    return 20 + (index < 0 ? 0 : order.length - index)
}

// Each layer owns its DOM and visible IDs. Reprojecting never replaces unchanged IDs.
export function useMapMarkerSet(idKey: 'poiId' | 'stationId') {
    const markers: Marker[] = []
    const visibleIds = shallowRef<string[]>([])

    function clear() {
        for (const marker of markers) {
            render(null, marker.getElement())
            marker.remove()
        }
        markers.length = 0
    }

    function project(instance: MapLibreMap, coveredBottom = 0) {
        const { clientWidth: width, clientHeight: height } = instance.getContainer()
        const visible = markers.flatMap(marker => {
            const { x, y } = instance.project(marker.getLngLat())
            const inView = x >= 0 && x <= width && y >= 0 && y <= height - coveredBottom
            // Buttons behind the mobile sheet must not receive sequential keyboard focus.
            const element = marker.getElement()
            const tabIndex = coveredBottom && !inView ? '-1' : '0'
            if (element.getAttribute('tabindex') !== tabIndex) element.setAttribute('tabindex', tabIndex)
            return inView ? [{ marker, x, y }] : []
        })
        const next = visible.map(({ marker }) => marker.getElement().dataset[idKey]!)
        const current = visibleIds.value
        if (current.length !== next.length || next.some((id, i) => id !== current[i])) visibleIds.value = next
        return visible
    }

    onBeforeUnmount(clear)
    return { markers, visibleIds, clear, project }
}
