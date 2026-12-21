import { computed, nextTick, ref, watch, type Ref } from 'vue'
import { type AnalysisLayer, type AnalysisTab, type SatelliteMode } from '@/place-analysis'
import { ndviBands } from '@/utils/satellite'
import { useWindOverlay } from '@/composables/useWindOverlay'
import { useMapControls, useTabLayers } from '@/composables/useMapControls'
import { useMarkerHighlight } from '@/composables/useMarkerHighlight'
import { useAnalysisPois } from '@/composables/useAnalysisPois'
import { useSatelliteDisplay } from '@/composables/useSatelliteDisplay'
import { useObjectOverlay, useAirOverlay } from '@/composables/useMarkerOverlays'
import type { usePrimarySelection } from './usePrimarySelection'
import type { usePlaceAnalysis } from './usePlaceAnalysis'
import type { useAnalysisAirHistory } from './useAnalysisAirHistory'
import type { useSheetLayout } from './useSheetLayout'

export function useAnalysisLayers(
    primary: ReturnType<typeof usePrimarySelection>,
    analysis: ReturnType<typeof usePlaceAnalysis>,
    history: ReturnType<typeof useAnalysisAirHistory>,
    activeTab: Ref<AnalysisTab>,
    vegetationEnabled: Ref<boolean>,
    layout: Pick<ReturnType<typeof useSheetLayout>, 'showMapAndFocus' | 'revealMobileMap'> & {
        mobile: Ref<boolean>
        geocodingPreview: Ref<unknown>
        fitContext(): void
        keepStationClearOfWind(): void
    },
) {
    const { requests, replacingSelection, place, hasSelection } = primary
    const { drafting } = primary.draft
    const { realDate, satelliteNeedsRadius, appliedRadius } = requests
    const { displayedGeometry, geometryStale, satelliteStaleRadius, satelliteData, satelliteLayers } = requests.mapData
    const { historyStation, mapStations, selectedStationId } = history
    const { mobile, geocodingPreview, showMapAndFocus, revealMobileMap } = layout
    const realPoi = computed(() => analysis.blocks.poi.response?.blocks.poi)
    const { manual, showObjects, showStations, showSatellite } = useTabLayers(activeTab)
    const firstCenter = computed(() => displayedGeometry.value?.place.point ?? place.value)
    const mapFrame = computed(() => ({
        center: firstCenter.value,
        area: displayedGeometry.value?.analysis_area ?? null,
        bounds: displayedGeometry.value?.analysis_bounds ?? null,
        radius: displayedGeometry.value?.radius_m ?? appliedRadius.value,
        stale: geometryStale.value || replacingSelection.value,
    }))
    const {
        satelliteOverlay: normalSatelliteOverlay, satelliteAvailable, satelliteLabel, previewAvailable, activeSatelliteLegend,
        ndviLegendVisible, satelliteMode, satelliteOpacity, togglePreview, resetSatelliteDisplay,
    } = useSatelliteDisplay(requests.mapData, activeTab, replacingSelection, vegetationEnabled, showSatellite)
    const selectedBands = ref<number[]>([])
    const currentObservation = computed(() => satelliteNeedsRadius.value || satelliteStaleRadius.value !== null
        ? undefined : satelliteData.value?.selected)
    const satelliteOverlay = computed(() => {
        const base = normalSatelliteOverlay.value
        const bands = activeSatelliteLegend.value && selectedBands.value.length
            && activeTab.value === 'satellite' && base.mode === 'ndvi' ? ndviBands(activeSatelliteLegend.value) : []
        const ndviColors = selectedBands.value.length === bands.length ? '' : selectedBands.value
            .flatMap(index => bands[index]?.colors ?? []).map(color => color.slice(1).toLowerCase()).join('-')
        return { ...base, ndviColors }
    })
    const pois = useAnalysisPois(realPoi, activeTab, showObjects)
    const {
        objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible,
        toggleMapCategory, setMapCategories,
    } = useObjectOverlay(pois, activeTab)
    const showWind = ref(false)
    const windEnabled = computed(() => showWind.value && activeTab.value === 'air')
    const windMapVisible = computed(() => windEnabled.value && !drafting.value && !geocodingPreview.value)
    const wind = useWindOverlay(windEnabled, windMapVisible, firstCenter, () => {
        const station = historyStation.value
        return showStations.value && hasSelection.value && station?.crs === 'EPSG:4326' ? station : null
    }, layout.keepStationClearOfWind)
    const { highlighted: highlightedStation, highlight: highlightStation } = useMarkerHighlight([activeTab, mapStations, showStations, selectedStationId])
    const airOverlay = useAirOverlay(history, wind, showStations)

    watch(realDate, () => {
        satelliteMode.value = 'snapshot'
        selectedBands.value = []
    }, { flush: 'sync' })

    function changeSatelliteMode(mode: SatelliteMode) {
        if (!satelliteLayers.value?.[mode === 'ndvi' ? 'ndvi' : 'true-color']) return
        if (satelliteMode.value === mode) return
        satelliteMode.value = mode
        if (showSatellite.value && previewAvailable.value) revealMobileMap()
    }

    function toggleSatellitePreview() {
        if (!togglePreview() || !mobile.value) return
        showMapAndFocus()
        void nextTick(layout.fitContext)
    }
    watch(place, () => {
        selectedBands.value = []
        resetSatelliteDisplay()
    }, { flush: 'sync' })

    const {
        showRadius, showServiceBoundary, layerOrder, availableLayerOrder, moveLayer,
    } = useMapControls(() => ({
        objects: availableMapCategories.value.length > 0,
        stations: airOverlay.value.stations.length > 0,
        radius: !!displayedGeometry.value?.analysis_area,
        satellite: satelliteAvailable.value,
    }))

    const checkedLayers = computed<Record<AnalysisLayer, boolean>>(() => ({
        objects: allMapCategoriesVisible.value,
        stations: showStations.value,
        satellite: showSatellite.value,
        radius: showRadius.value,
    }))
    function changeMapLayer(key: AnalysisLayer, visible: boolean | null) {
        if (visible === null) {
            if (key === 'objects') setMapCategories(true)
            delete manual[key]
            return
        }
        if (key === 'objects') setMapCategories(visible)
        else if (key === 'stations') showStations.value = visible
        else if (key === 'radius') showRadius.value = visible
        else {
            showSatellite.value = visible
            if (visible && satelliteLayers.value) revealMobileMap()
        }
    }

    return {
        mapFrame, pois, objectOverlay, availableMapCategories, allMapCategoriesVisible, someMapCategoriesVisible, toggleMapCategory,
        wind, windEnabled, windMapVisible, showWind, showStations, highlightedStation, highlightStation, airOverlay,
        satelliteOverlay, currentObservation, selectedBands, satelliteMode, satelliteOpacity, satelliteLabel,
        previewAvailable, activeSatelliteLegend, ndviLegendVisible, showSatellite, changeSatelliteMode, toggleSatellitePreview,
        showRadius, showServiceBoundary, layerOrder, availableLayerOrder, moveLayer, manual, checkedLayers, changeMapLayer,
    }
}
