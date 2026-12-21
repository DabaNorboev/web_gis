import { computed, nextTick, useTemplateRef, type Ref } from 'vue'
import type { AnalysisTab } from '@/place-analysis'
import type PlaceAnalysisMap from '@/components/place-analysis/PlaceAnalysisMap.vue'
import type { MarkerKind } from '@/composables/useMapPicking'
import type { AnalysisBlockKey } from '@/types/placeAnalysis'
import type { usePrimarySelection } from './usePrimarySelection'
import type { useAnalysisAirHistory } from './useAnalysisAirHistory'
import type { useAnalysisLayers } from './useAnalysisLayers'
import type { useAnalysisSearch } from './useAnalysisSearch'
import type { useAnalysisSheet } from './useAnalysisSheet'

export function useResultNavigation(
    primary: ReturnType<typeof usePrimarySelection>,
    history: ReturnType<typeof useAnalysisAirHistory>,
    layers: ReturnType<typeof useAnalysisLayers>,
    search: ReturnType<typeof useAnalysisSearch>,
    sheet: ReturnType<typeof useAnalysisSheet>,
    activeTab: Ref<AnalysisTab>,
    mapRef: Readonly<Ref<InstanceType<typeof PlaceAnalysisMap> | null>>,
    openResults: () => void,
) {
    const { hasSelection, draft: { drafting }, requests: { airData } } = primary
    const { selectedStationId, stationContext, historyStation, nearestMappedStation } = history
    const { highlightStation, showStations, mapFrame } = layers
    const { selectedPoiId, mapPois, activeCategory, highlightPoi } = layers.pois
    const { geocodingPreview, localSearchRef } = search
    const { mobile, position: sheetPosition } = sheet
    const resultsPanel = useTemplateRef<HTMLElement>('resultsPanel')
    function focusWindSummary() {
        if (mobile.value) sheetPosition.value = 'full'
        void nextTick(() => document.getElementById('pa-wind-summary')?.focus())
    }
    const stationToShow = computed(() => {
        const view = mapRef.value
        if (!showStations.value || !view?.mapReady || drafting.value || geocodingPreview.value) return null
        const selected = historyStation.value
        if (selected?.crs === 'EPSG:4326' && (stationContext.value || activeTab.value === 'air')
            && !view.visibleStationIds.includes(selected.id)) {
            return { point: selected, selected: true, label: 'Показать станцию' }
        }
        const nearest = nearestMappedStation.value
        if (activeTab.value === 'air' && primary.requests.mapData.displayedGeometry.value && !view.visibleStationIds.length && nearest?.crs === 'EPSG:4326') {
            return { point: nearest, selected: false, label: 'Показать ближайшую станцию' }
        }
        return null
    })

    function selectTab(tab: AnalysisTab) {
        if (!hasSelection.value) return
        activeTab.value = tab
    }

    function openAnalysisTab(key: AnalysisBlockKey) {
        const tab = key === 'poi' ? 'objects' : key
        selectTab(tab)
        void nextTick(() => document.getElementById(`pa-tab-${tab}`)?.focus())
    }

    function selectMarker(kind: MarkerKind, id: string) {
        if (kind === 'address') localSearchRef.value?.choose(id)
        else if (kind === 'station') selectStationFromMap(id)
        else selectPoiFromMap(id)
    }

    function highlightMarker(kind: MarkerKind, id: string | null, source: 'pointer' | 'focus') {
        if (kind === 'address') localSearchRef.value?.highlightFromMap(id, source)
        else if (kind === 'station') highlightStation(id, source)
        else highlightPoi(id, source)
    }

    function scrollToPoi(id: string) {
        void nextTick(() => {
            const row = Array.from(resultsPanel.value?.querySelectorAll<HTMLElement>('[data-poi-id]') ?? [])
                .find(element => element.dataset.poiId === id)
            row?.scrollIntoView({ block: 'nearest' })
            row?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
        })
    }

    function selectPoi(id: string) {
        stationContext.value = null
        selectedPoiId.value = id
        if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
        void nextTick(() => mapRef.value?.camera.centerPoi(id))
    }

    function selectPoiFromMap(id: string) {
        const poi = mapPois.value.find(item => item.id === id)
        if (!poi) return
        openResults()
        selectTab('objects')
        if (activeCategory.value !== 'all') activeCategory.value = poi.category
        selectPoi(id)
        scrollToPoi(id)
    }

    function selectStation(id: string) {
        const station = airData.value?.stations.find(item => item.id === id)
        if (!station) return
        if (station.crs === 'EPSG:4326') {
            search.clearSearchDraft()
        }
        selectedPoiId.value = null
        selectedStationId.value = id
        stationContext.value = station.crs === 'EPSG:4326' ? { lon: station.lon, lat: station.lat } : null
        void nextTick(() => document.getElementById('pa-air-station')?.focus())
    }

    function selectStationFromMap(id: string) {
        openResults()
        selectTab('air')
        selectStation(id)
    }

    const canReturnToArea = computed(() => !drafting.value && !geocodingPreview.value
        && mapRef.value?.mapReady && mapFrame.value.bounds && (stationContext.value || selectedPoiId.value))

    function returnToArea() {
        selectedPoiId.value = null
        stationContext.value = null
        if (mobile.value && sheetPosition.value === 'full') sheetPosition.value = 'half'
        void nextTick(() => {
            mapRef.value?.camera.fitPlace()
            mapRef.value?.focusMap()
        })
    }

    function showStationOnMap() {
        const target = stationToShow.value
        if (!target) return
        if (mobile.value) sheetPosition.value = 'collapsed'
        if (target.selected && !stationContext.value) stationContext.value = { lon: target.point.lon, lat: target.point.lat }
        else void nextTick(() => mapRef.value?.camera.fitStation(target.point))
        void nextTick(() => mapRef.value?.focusMap())
    }

    return {
        selectTab, openAnalysisTab, selectMarker, highlightMarker, selectPoi, selectStation,
        canReturnToArea, returnToArea, showStationOnMap, stationToShow, focusWindSummary,
    }
}
