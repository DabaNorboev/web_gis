import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import type PlaceAnalysisMap from '@/components/place-analysis/PlaceAnalysisMap.vue'
import type { AnalysisTab } from '@/place-analysis'
import { useAnalysisSearch } from '@/composables/useAnalysisSearch'
import { useMapPointSelection } from '@/composables/useMapPointSelection'
import { usePrimarySelection } from '@/composables/usePrimarySelection'
import { useAnalysisAirHistory } from '@/composables/useAnalysisAirHistory'
import { useAnalysisPreferences } from '@/composables/useAnalysisPreferences'
import { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import { useAnalysisHeader } from '@/composables/useAnalysisHeader'
import { useSheetLayout } from '@/composables/useSheetLayout'
import { useAnalysisSheet } from '@/composables/useAnalysisSheet'

// One page session owns place changes, draft confirmation and the shared panel focus.
export function useAnalysisSession() {
    const mapRef = useTemplateRef<InstanceType<typeof PlaceAnalysisMap>>('mapRef')
    const { vegetationEnabled } = useAnalysisPreferences()
    const analysis = usePlaceAnalysis({ satelliteEnabled: vegetationEnabled.value })
    const sheet = useAnalysisSheet()
    const { mobile } = sheet
    const primary = usePrimarySelection(analysis, vegetationEnabled, {
        resolveAddress: address => acceptLocalAddress(address),
        clearAddress: () => search.clearAddress(),
        started: showAnalysis,
    })
    const { place, hasSelection, requests, acceptLocalAddress } = primary
    const { pickMode, moveMode, drafting } = primary.draft
    const { nextRadius: draftAnalysisRadius, airData, loadBlock } = requests
    const search = useAnalysisSearch(primary.draft, () => mapRef.value?.restorePendingPoint())
    const activeTab = ref<AnalysisTab>('overview')
    const history = useAnalysisAirHistory(airData, () => analysis.blocks.air.phase === 'loading', () => loadBlock('air'))
    const { stationContext, pickedHour, selectedStationId } = history
    const sheetHidden = computed(() => mobile.value && drafting.value)
    const layout = useSheetLayout(sheet, sheetHidden, hasSelection, () => mapRef.value?.focusMap())
    const { sheetClosed } = layout
    const { transitionPending } = primary.pointReference
    const header = useAnalysisHeader(
        () => mobile.value && !sheetClosed.value && !sheetHidden.value,
        () => transitionPending.value,
    )
    const { placeMenuOpen, focusPlaceControl, togglePlaceMenu, radiusOpen } = header
    const point = useMapPointSelection(primary, {
        mapRef, sheet, search, draftAnalysisRadius, focusPlaceControl,
        closeMenus(entering) {
            placeMenuOpen.value = false
            mapRef.value?.closeMenus()
            if (entering) {
                search.dismissModeMenu()
                radiusOpen.value = false
            }
        },
    })
    const { enterPointMode, cancelPoint } = point

    function showAnalysis() {
        radiusOpen.value = false
        if (placeMenuOpen.value) void nextTick(focusPlaceControl)
        placeMenuOpen.value = false
        stationContext.value = null
        sheet.open()
        void nextTick(() => mapRef.value?.camera.fitContext())
    }

    function activatePlaceControl() {
        if (pickMode.value || moveMode.value) cancelPoint()
        else if (hasSelection.value) togglePlaceMenu()
        else enterPointMode('pick')
    }

    watch(place, (current, previous) => {
        if (current.id === null && previous.id !== null) search.searchQuery.value = ''
        requests.resetPlace()
        selectedStationId.value = null
        stationContext.value = null
        pickedHour.value = null
    }, { flush: 'sync' })

    return { mapRef, analysis, primary, history, header, point, search, activeTab, sheet, sheetHidden, layout, vegetationEnabled, activatePlaceControl }
}
