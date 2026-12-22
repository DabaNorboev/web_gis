import { computed, nextTick, onBeforeUnmount, shallowRef, useId, useTemplateRef } from 'vue'
import { Marker, type Map as MapLibreMap } from 'maplibre-gl'
import type { MultiPolygon, Point, Polygon, Position } from 'geojson'
import { categoryMeta, type PoiCategory } from '@/place-analysis'

export const poiSpacing = 44

export type MapPoi = { diningDetails?: string; id: string; category: PoiCategory; name: string; lon: number; lat: number; distance_m: number; geometry?: Point | Polygon | MultiPolygon; comparisonSides?: string[] }

export function useMapPoiGroups(pois: () => MapPoi[], focusMap: () => void) {
    const poiGroups = new Map<string, { marker: Marker; items: MapPoi[] }>()
    const activePoiGroup = shallowRef<{ key: string; items: MapPoi[] } | null>(null)
    const poiGroupList = useTemplateRef<{ focusHeading(): void; containsFocus(): boolean | undefined }>('poiGroupList')
    const poiGroupListId = useId()
    const mapPoisById = computed(() => new Map(pois().map(poi => [poi.id, poi])))

    function setPoiGroup(key: string | null, restoreFocus = false) {
        const previous = activePoiGroup.value?.key
        const previousTrigger = poiGroups.get(previous ?? '')?.marker.getElement()
        previousTrigger?.setAttribute('aria-expanded', 'false')
        previousTrigger?.removeAttribute('aria-controls')
        const group = key === null ? undefined : poiGroups.get(key)
        activePoiGroup.value = group && key !== null ? { key, items: group.items } : null
        if (group) {
            const trigger = group.marker.getElement()
            trigger.setAttribute('aria-expanded', 'true')
            trigger.setAttribute('aria-controls', poiGroupListId)
            void nextTick(() => poiGroupList.value?.focusHeading())
        } else if (restoreFocus) {
            if (previousTrigger) previousTrigger.focus({ preventScroll: true })
            else focusMap()
        }
    }

    function syncPoiGroups(instance: MapLibreMap, poiMarkers: Marker[], visiblePois: { marker: Marker; x: number; y: number }[], areas: Position[][], selectedId: string | null) {
        const groups: { anchor: Marker; category: PoiCategory; x: number; y: number; members: Marker[] }[] = []
        // Work in screen pixels so this only controls marker presentation.
        const spacing = poiSpacing
        const occupied: { x: number; y: number; category?: PoiCategory }[] = []
        for (const { marker, x, y } of visiblePois) {
            const poi = mapPoisById.value.get(marker.getElement().dataset.poiId!)
            if (!poi) continue
            // Keep the selected marker at its exact anchor, even for coincident points.
            if (poi.id === selectedId) {
                occupied.push({ x, y })
                continue
            }
            const group = groups.find(group => group.category === poi.category
                && Math.abs(group.x - x) < spacing && Math.abs(group.y - y) < spacing)
            if (group) group.members.push(marker)
            else groups.push({ anchor: marker, category: poi.category, x, y, members: [marker] })
        }
        const grouped = new Set<Marker>()
        const keys = new Set<string>()
        const offsets = new Map<Marker, number>()
        // Most views need no collision offset. Project the rings once, only on demand.
        let rings: { x: number; y: number }[][] | undefined
        const projectedRings = () => rings ??= areas.filter(ring => ring.length > 3)
            .map(ring => ring.map(([lon, lat]) => instance.project([lon!, lat!])))
        for (const group of groups) {
            const available = (x: number) => !occupied.some(p => p.category !== group.category
                && Math.abs(x - p.x) < spacing && Math.abs(group.y - p.y) < spacing)
            // A collision offset is only presentational and must stay in the anchor's displayed area.
            const dx = available(group.x) ? 0 : [spacing, -spacing].find(offset => {
                const x = group.x + offset
                return available(x) && projectedRings().some(ring => {
                    const crossings = ring.slice(1).flatMap((b, i) => {
                        const a = ring[i]!
                        if ((a.y > group.y) === (b.y > group.y)) return []
                        return [a.x + (b.x - a.x) * (group.y - a.y) / (b.y - a.y)]
                    })
                    const left = Math.min(...crossings), right = Math.max(...crossings)
                    return left <= Math.min(x, group.x) && Math.max(x, group.x) <= right
                })
            }) ?? 0
            occupied.push({ x: group.x + dx, y: group.y, category: group.category })
            if (group.members.length < 2) {
                offsets.set(group.anchor, dx)
                continue
            }
            const items = group.members.map(marker => mapPoisById.value.get(marker.getElement().dataset.poiId!)!)
            const key = JSON.stringify(items.map(poi => poi.id))
            keys.add(key)
            for (const member of group.members) grouped.add(member)
            const existing = poiGroups.get(key)
            if (existing) {
                existing.items = items
                const anchor = group.anchor.getLngLat()
                const current = existing.marker.getLngLat()
                if (current.lng !== anchor.lng || current.lat !== anchor.lat) existing.marker.setLngLat(anchor)
                if (existing.marker.getOffset().x !== dx) existing.marker.setOffset([dx, 0])
                if (activePoiGroup.value?.key === key) activePoiGroup.value = { key, items }
                continue
            }
            const button = document.createElement('button')
            button.type = 'button'
            button.className = 'pa-map-poi-group'
            button.textContent = String(items.length)
            button.dataset.poiGroupCategory = group.category
            button.style.backgroundColor = categoryMeta[group.category].color
            button.setAttribute('aria-label', `${categoryMeta[group.category].label} в группе: ${items.length}`)
            button.setAttribute('aria-expanded', 'false')
            button.addEventListener('click', event => {
                event.stopPropagation()
                if (activePoiGroup.value?.key === key) setPoiGroup(null, true)
                else setPoiGroup(key)
            })
            const marker = new Marker({ element: button, offset: [dx, 0] }).setLngLat(group.anchor.getLngLat()).addTo(instance)
            poiGroups.set(key, { marker, items })
        }
        let recoverFocus = false
        for (const [key, { marker }] of poiGroups) {
            if (keys.has(key)) continue
            recoverFocus ||= document.activeElement === marker.getElement()
            marker.remove()
            poiGroups.delete(key)
        }
        if (activePoiGroup.value && !keys.has(activePoiGroup.value.key)) {
            setPoiGroup(null, poiGroupList.value?.containsFocus())
        }
        for (const marker of poiMarkers) {
            const element = marker.getElement()
            const hide = grouped.has(marker)
            recoverFocus ||= hide && document.activeElement === element
            if (element.hidden !== hide) element.hidden = hide
            const offset = offsets.get(marker) ?? 0
            if (marker.getOffset().x !== offset) marker.setOffset([offset, 0])
        }
        if (recoverFocus) focusMap()
    }

    function orderPoiGroups(selectedPoi: string | null, highlightedPoi: string | null, rank: number) {
        for (const { marker, items } of poiGroups.values()) {
            const element = marker.getElement()
            const selected = items.some(poi => poi.id === selectedPoi)
            const highlighted = items.some(poi => poi.id === highlightedPoi)
            element.classList.toggle('is-selected', selected)
            element.classList.toggle('is-highlighted', highlighted)
            element.style.zIndex = String(selected ? 80 : highlighted ? 79 : rank)
        }
    }

    onBeforeUnmount(() => {
        for (const { marker } of poiGroups.values()) marker.remove()
        poiGroups.clear()
    })
    return { activePoiGroup, poiGroupListId, setPoiGroup, syncPoiGroups, orderPoiGroups }
}
