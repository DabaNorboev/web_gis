import { watchEffect } from 'vue'
import { Marker, Popup, type Map as MapLibreMap } from 'maplibre-gl'
import type { DiningPlace } from '@/types/placeAnalysis'

export function useDiningMarkers(map: () => MapLibreMap | null, places: () => DiningPlace[] | null | undefined) {
    const markers = new Map<number, Marker>()
    watchEffect(cleanup => {
        const target = map()
        if (!target) return
        for (const p of places() ?? []) {
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'pa-dining-marker'
            button.textContent = '₽'
            button.setAttribute('aria-label', p.name + ' · ' + p.price + ' ₽')
            const popup = new Popup({ className: 'pa-dining-popup', offset: 16 })
                .setText([p.name, p.kind, p.cuisine + ' кухня', p.price + ' ₽ (дата неизвестна)', Math.round(p.distance_m) + ' м'].join(' · '))
            // Native button activation already emits click on Enter and Space.
            button.addEventListener('keypress', event => event.stopImmediatePropagation())
            const marker = new Marker({ element: button }).setLngLat([p.lon, p.lat]).setPopup(popup).addTo(target)
            button.addEventListener('click', event => { event.stopPropagation(); marker.togglePopup() })
            markers.set(p.id, marker)
        }
        cleanup(() => {
            markers.forEach(marker => marker.remove())
            markers.clear()
        })
    })
    return (p: DiningPlace, inset: number) => {
        const marker = markers.get(p.id)
        if (!marker) return
        map()?.easeTo({ center: marker.getLngLat(), duration: 0, offset: [0, -inset / 2] })
        if (!marker.getPopup()?.isOpen()) marker.togglePopup()
    }
}
