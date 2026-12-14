import { onBeforeUnmount } from 'vue'
import { Marker, type Map as MapLibreMap, type GeoJSONSource } from 'maplibre-gl'
import { addressFeatures, type AddressSearchPreview } from '@/utils/addressMap'

export function useMapAddressPreview(
    getMap: () => MapLibreMap | null,
    preview: () => AddressSearchPreview | null | undefined,
    highlight: (id: string | null, source: 'pointer' | 'focus') => void,
    select: (id: string) => void,
) {
    const addressMarkers: Marker[] = []
    let renderedAddressGroup: AddressSearchPreview['groups'][number] | undefined

    function clearAddressMarkers() {
        for (const marker of addressMarkers) marker.remove()
        addressMarkers.length = 0
    }

    function syncAddressPreview() {
        const map = getMap()
        if (!map) return
        const state = preview()
        const source = map.getSource('pa-address-preview') as GeoJSONSource | undefined
        source?.setData(state ? addressFeatures(state) : { type: 'FeatureCollection', features: [] })
        const group = state?.groups[0]
        if (renderedAddressGroup !== group) {
            renderedAddressGroup = group
            clearAddressMarkers()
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
                element.addEventListener('pointerenter', () => highlight(object.id, 'pointer'))
                element.addEventListener('pointerleave', () => highlight(null, 'pointer'))
                element.addEventListener('focus', () => highlight(object.id, 'focus'))
                element.addEventListener('blur', () => highlight(null, 'focus'))
                element.addEventListener('click', event => { event.stopPropagation(); select(object.id) })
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
        const map = getMap()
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

    onBeforeUnmount(clearAddressMarkers)
    return { syncAddressPreview, spaceAddressMarkers }
}

export function addAddressLayers(map: MapLibreMap) {
    map.addSource('pa-address-preview', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } })
    map.addLayer({ id: 'pa-address-fill', type: 'fill', source: 'pa-address-preview', filter: ['==', '$type', 'Polygon'],
        paint: { 'fill-color': ['case', ['get', 'highlighted'], '#d18c24', '#387d91'], 'fill-opacity': ['case', ['get', 'highlighted'], .5, .18] } })
    map.addLayer({ id: 'pa-address-outline', type: 'line', source: 'pa-address-preview', filter: ['==', '$type', 'Polygon'],
        paint: { 'line-color': ['case', ['get', 'highlighted'], '#925b05', '#387d91'], 'line-width': ['case', ['get', 'highlighted'], 4, 2] } })
    map.addLayer({ id: 'pa-address-point', type: 'circle', source: 'pa-address-preview', filter: ['==', '$type', 'Point'],
        paint: { 'circle-color': ['case', ['get', 'highlighted'], '#d18c24', '#387d91'], 'circle-radius': 9, 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } })
}
