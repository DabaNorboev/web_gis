import type { MapDraft } from '@/place-analysis'
import { ref, shallowRef, watch, type CSSProperties, type Ref } from 'vue'
import { LngLatBounds, type LngLat, type Map as MapLibreMap } from 'maplibre-gl'
import type { AnalysisPoint } from '@/place-analysis'
import type { AddressSearchPreview } from '@/utils/addressMap'
import type { AirOverlay } from './useMapAir'
import type { ComparisonOverlay } from './useMapComparison'

export const scaleControlWidth = 90

interface CameraContext {
    air: Pick<AirOverlay, 'stationContext' | 'stations' | 'showStations' | 'comparisonStationIds'>
    center: AnalysisPoint
    radius: number
    bottomInset?: () => number
    analysisBounds: [number, number, number, number] | null
    addressPreview: AddressSearchPreview | null
    draft: Pick<MapDraft, 'draftMode' | 'moveMode' | 'pendingPoint' | 'pendingDraggable' | 'pendingStreet'>
    comparison: ComparisonOverlay | null
}

export function useMapCamera(getMap: () => MapLibreMap | null, readyMap: () => MapLibreMap | null,
    container: Ref<HTMLElement | null>, props: CameraContext,
    anchors: { selectedStationElement: () => HTMLElement | undefined; poiPosition: (id: string) => { center: LngLat; zoomDelta: number } | undefined }) {
    const draftCardPosition = shallowRef<CSSProperties>()
    const canZoomIn = ref(false)
    const canZoomOut = ref(false)

    function fitContext() {
        const map = getMap()
        if (props.draft.draftMode || props.draft.moveMode) return
        if (props.comparison?.points.length === 2 && map) {
            const bounds = new LngLatBounds()
            for (const point of props.comparison.points) {
                bounds.extend([point.lon, point.lat])
                if (point.bounds) bounds.extend(point.bounds)
            }
            for (const station of props.air.stations) {
                if (props.air.showStations && props.air.comparisonStationIds?.includes(station.id)) bounds.extend([station.lon, station.lat])
            }
            const padding = contextPadding()
            if (padding && container.value && !bounds.isEmpty()) {
                const mapTop = container.value.getBoundingClientRect().top
                const sideSwitch = container.value.closest('.pa-map-shell')?.querySelector('.pa-comparison-map')
                const stationPadding = props.air.showStations && sideSwitch ? sideSwitch.getBoundingClientRect().bottom - mapTop + 40 : 0
                const covered = props.bottomInset?.() ?? 0
                // In the narrow strip above a full sheet, keep room for both place markers.
                const top = Math.max(70, Math.min(stationPadding, container.value.clientHeight - covered - 66))
                const bottom = Math.min(Math.max(padding.bottom, covered + 16), container.value.clientHeight - top - 32)
                // On mobile the scale sits just above the sheet, in the same strip as the markers.
                const left = covered ? Math.max(padding.left, scaleControlWidth + 30) : padding.left
                map.fitBounds(bounds, { padding: { ...padding, top, left, bottom: Math.max(0, bottom) }, maxZoom: 15.15, duration: 0 })
            }
            return
        }
        fitMapBounds(false)
    }

    function fitStation(point: AnalysisPoint) {
        fitMapBounds(false, point)
    }

    function keepStationClearOfWind() {
        if (!props.air.stationContext) return
        const marker = anchors.selectedStationElement()
        const card = container.value?.closest('.pa-map-shell')?.querySelector('.pa-wind--map')
        if (!marker || !card) return
        const cardBounds = card.getBoundingClientRect()
        const label = marker.querySelector('.pa-map-station__name')
        if ([marker, label].some(element => {
            if (!element) return false
            const bounds = element.getBoundingClientRect()
            return bounds.right > cardBounds.left && bounds.left < cardBounds.right
                && bounds.bottom > cardBounds.top && bounds.top < cardBounds.bottom
        })) fitStation(props.air.stationContext)
    }

    function fitMapBounds(focusPlace: boolean, station = props.air.stationContext) {
        const map = readyMap()
        if (!map || !container.value) return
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
        if (previewBounds && padding) {
            const list = container.value.closest('.pa-page')?.querySelector('.pa-header .pa-local-options')?.getBoundingClientRect()
            const area = container.value.getBoundingClientRect()
            if (list && list.right > area.left && list.bottom > area.top) {
                const available = area.height - padding.bottom - 88
                padding.top = Math.max(padding.top, Math.min(available, list.bottom - area.top + 20))
            }
        }
        if (padding) map.fitBounds(bounds, { padding, maxZoom: previewBounds ? 16.5 : 15.15, duration: 0 })
    }

    function contextPadding(frameStation = false) {
        const area = container.value?.getBoundingClientRect()
        if (!area?.width || !area.height) return null
        const shell = container.value?.closest('.pa-map-shell')
        const menu = Array.from(shell?.querySelectorAll<HTMLElement>('.pa-map-popover') ?? []).find(item => item.clientWidth)
        const stacked = window.matchMedia('(max-width: 820px)').matches
        const bottom = cameraBottomInset(area.height)
        const zoomBottom = frameStation ? shell?.querySelector('.pa-map-zoom')?.getBoundingClientRect().bottom : undefined
        const windWidth = frameStation ? shell?.querySelector('.pa-wind--map')?.getBoundingClientRect().width ?? 0 : 0
        // On mobile the pinned legend occupies the space below the zoom controls.
        const legendBottom = stacked && frameStation && menu?.matches('.pa-air-key')
            ? menu.getBoundingClientRect().bottom : undefined
        const controlsBottom = legendBottom ?? zoomBottom
        const bottomPadding = (stacked ? 16 : 32) + bottom
        const top = Math.max(stacked ? 24 : 32, controlsBottom === undefined ? 0 : controlsBottom - area.top + 22)
        return {
            top: legendBottom ? Math.min(top, Math.max(0, area.height - bottomPadding - 32)) : top,
            left: stacked ? 16 : 32,
            bottom: bottomPadding,
            right: stacked ? 60 : Math.min(Math.max((menu?.clientWidth ?? 0) + 32, windWidth ? windWidth + 48 : 0), area.width - 120),
        }
    }

    function cameraBottomInset(height: number) {
        // At full height keep the scene framed for the next useful view of the map.
        const inset = props.bottomInset?.() ?? 0
        const limit = props.draft.draftMode || props.draft.moveMode ? height : Math.max(224, height * .55)
        return Math.min(inset, limit, height * .72)
    }

    function positionDraftCard() {
        const map = getMap()
        if (!map || !container.value || !props.draft.draftMode || !props.draft.pendingPoint) {
            draftCardPosition.value = undefined
            return
        }
        const height = container.value.clientHeight
        const { lon, lat } = props.draft.pendingPoint
        const anchor = map.project([lon, lat])
        const top = Math.min(58, height / 4)
        const bottom = Math.min(22, height / 4)
        const gap = 18
        const y = Math.max(top, Math.min(anchor.y, height - bottom))
        const above = y - gap - top
        const below = height - y - gap - bottom
        const showAbove = above >= Math.min(200, below)
        draftCardPosition.value = {
            '--pa-point-anchor-x': `${anchor.x}px`,
            ...(showAbove ? { bottom: `${height - y + gap}px` } : { top: `${y + gap}px` }),
            maxHeight: `${Math.max(0, showAbove ? above : below)}px`,
        }
    }

    function syncZoom() {
        const map = getMap()
        if (!map) return
        canZoomIn.value = map.getZoom() < map.getMaxZoom()
        canZoomOut.value = map.getZoom() > map.getMinZoom()
    }

    function zoomMap(step: 1 | -1) {
        const map = getMap()
        if (step === 1) map?.zoomIn()
        else map?.zoomOut()
    }

    function centerPoi(id: string) {
        const target = anchors.poiPosition(id)
        const map = readyMap()
        const area = container.value
        if (!target || !map || !area) return
        const { center, zoomDelta } = target
        const inset = cameraBottomInset(area.clientHeight)
        if (props.comparison) {
            map.easeTo({ center, offset: [0, -inset / 2], duration: 0 })
            return
        }
        const zoom = map.getZoom()
        const nextZoom = Math.max(zoom, Math.min(18, map.getMaxZoom(), zoom + zoomDelta))
        const { x, y } = map.project(center)
        // Keep the caption clear of the toolbar, map controls and mobile sheet.
        const margin = Math.min(120, area.clientWidth / 2)
        if (nextZoom === zoom && x >= margin && x <= area.clientWidth - margin
            && y >= 120 && y <= area.clientHeight - inset - 88) return
        map.easeTo({ center, zoom: nextZoom, offset: [0, -inset / 2], duration: 0 })
    }

    watch([() => props.comparison?.points, () => props.air.comparisonStationIds],
        () => { if (props.comparison?.points.length === 2) fitContext() }, { flush: 'post' })
    watch([() => props.center.lon, () => props.center.lat, () => props.radius], ([lon, lat], [oldLon, oldLat]) => {
        if (lon !== oldLon || lat !== oldLat) getMap()?.jumpTo({ center: [lon, lat] })
        fitContext()
    })

    watch([() => props.draft.pendingPoint, () => props.draft.draftMode], ([p], [previous]) => {
        positionDraftCard()
        const map = getMap()
        if (!p || p === previous || props.draft.draftMode || !props.draft.pendingDraggable || !map) return
        map.easeTo({
            center: [p.lon, p.lat],
            zoom: props.draft.pendingStreet ? Math.max(15, map.getZoom()) : map.getZoom(),
            offset: [0, -cameraBottomInset(container.value?.clientHeight ?? 0) / 2],
            duration: 0,
            padding: { top: 0, bottom: 0, left: 0, right: 0 },
        })
    }, { flush: 'post' })
    watch([
        () => props.analysisBounds?.[0], () => props.analysisBounds?.[1],
        () => props.analysisBounds?.[2], () => props.analysisBounds?.[3],
    ], fitContext)
    watch(() => props.air.stationContext, point => {
        if (point) fitContext()
    })

    return { fitContext, fitStation, fitPlace: () => fitMapBounds(true), keepStationClearOfWind,
        draftCardPosition, positionDraftCard, centerPoi, syncZoom, zoomMap, canZoomIn, canZoomOut }
}
