import type { Map as MapLibreMap, MapMouseEvent } from 'maplibre-gl'
import type { AnalysisPoint, MapDraft } from '@/place-analysis'
import type { AddressSearchPreview } from '@/utils/addressMap'

export type MarkerKind = 'address' | 'poi' | 'station'
export type MapEvents = {
    'select-point': [point: AnalysisPoint]
    'drag-point': [point: AnalysisPoint]
    'select-marker': [kind: MarkerKind, id: string]
    'highlight-marker': [kind: MarkerKind, id: string | null, origin: 'pointer' | 'focus']
    'cancel-pick': []
    'retry-satellite': []
    'open-wind': []
}

export function useMapPicking(
    getMap: () => MapLibreMap | null,
    props: { draft: MapDraft; addressPreview: AddressSearchPreview | null },
    emit: <K extends keyof MapEvents>(name: K, ...args: MapEvents[K]) => void,
) {
    function mapKeydown(event: KeyboardEvent) {
        if (!props.draft.pickMode && !props.draft.moveMode && !props.draft.draftMode) return
        const target = event.target
        if (target instanceof HTMLElement && target.closest('button')) return
        if (event.key === 'Enter' && (props.draft.pickMode || props.draft.moveMode)) {
            const center = getMap()?.getCenter()
            if (!center) return
            event.preventDefault()
            event.stopPropagation()
            const point = { lon: center.lng, lat: center.lat }
            if (props.draft.moveMode) emit('drag-point', point)
            else emit('select-point', point)
        } else if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            emit('cancel-pick')
        }
    }

    function mapClick(event: MapMouseEvent) {
        const map = getMap()
        if (props.draft.moveMode) return
        if (!props.draft.pickMode && props.addressPreview && map?.getLayer('pa-address-fill')) {
            const ids = new Set(map.queryRenderedFeatures(event.point, { layers: ['pa-address-fill', 'pa-address-point', 'pa-address-outline'] })
                .map(feature => feature.properties?.id as string))
            if (ids.size) {
                const [id] = ids
                if (ids.size === 1 && id) emit('select-marker', 'address', id)
                return
            }
        }
        if (!props.draft.pickMode && !props.addressPreview && map?.getLayer('pa-poi-fill')) {
            const feature = map.queryRenderedFeatures(event.point, { layers: ['pa-poi-fill'] })[0]
            if (typeof feature?.properties?.id === 'string') { emit('select-marker', 'poi', feature.properties.id); return }
        }
        emit('select-point', { lon: event.lngLat.lng, lat: event.lngLat.lat })
    }

    return { mapKeydown, mapClick }
}
