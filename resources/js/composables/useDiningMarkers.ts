import { onBeforeUnmount } from 'vue'
import { Popup, type Map as MapLibreMap } from 'maplibre-gl'
import type { MapPoi } from './useMapPoiGroups'

// One preview for the entire POI layer. Hover and focus never change the selected place.
export function useDiningPreview(map: () => MapLibreMap | null) {
    let popup: Popup | undefined
    let owner: HTMLButtonElement | undefined
    function close() {
        popup?.remove()
        owner = undefined
    }
    onBeforeUnmount(close)

    function bind(button: HTMLButtonElement, poi: MapPoi, label: string) {
        if (poi.category !== 'food') return
        const text = [label, poi.diningDetails ? poi.diningDetails + ' · дата цен неизвестна' : 'OpenStreetMap · чек и кухня неизвестны'].join(' · ')
        button.removeAttribute('title')
        button.setAttribute('aria-label', text)
        function show() {
            const target = map()
            if (!target || owner === button && popup?.isOpen()) return
            close()
            owner = button
            popup ??= new Popup({ className: 'pa-dining-popup', offset: 20, closeButton: false, focusAfterOpen: false, maxWidth: '240px' })
            popup.setLngLat([poi.lon, poi.lat]).setText(text).addTo(target)
        }
        button.addEventListener('pointerenter', event => { if (event.pointerType !== 'touch') show() })
        button.addEventListener('pointerleave', () => { if (owner === button && !button.matches(':focus')) close() })
        button.addEventListener('focus', show)
        button.addEventListener('blur', () => { if (owner === button) close() })
        button.addEventListener('click', show)
        button.addEventListener('keydown', event => { if (event.key === 'Escape' && owner === button) close() })
    }
    return { bind, close }
}
