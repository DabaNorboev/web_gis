import { computed, ref, watch, type Ref } from 'vue'
import type { AnalysisPoint } from '@/place-analysis'
import type { AnalysisAddress, AnalysisBlockKey, AnalysisPlace } from '@/types/placeAnalysis'
import { localAddressLabel } from '@/utils/addressLabels'
import { placeComparisonSummary } from '@/utils/placeComparisonSummary'
import type { usePrimarySelection } from './usePrimarySelection'
import type { usePlaceAnalysis } from './usePlaceAnalysis'
import type { usePlaceComparison, ComparisonSide } from './usePlaceComparison'
import type { usePlaceComparisonView } from './usePlaceComparisonView'

type Primary = Pick<ReturnType<typeof usePrimarySelection>,
    'requests' | 'draft' | 'place' | 'hasFreePoint' | 'pointReference' | 'pointLandmark' |
    'hasSelection' | 'commitPoint' | 'acceptLocalAddress' | 'commitRadius'>

export function useComparisonSession(
    primary: Primary,
    analysis: Pick<ReturnType<typeof usePlaceAnalysis>, 'blocks' | 'cancelledBlocks'>,
    comparison: ReturnType<typeof usePlaceComparison>,
    comparisonView: ReturnType<typeof usePlaceComparisonView>,
    options: {
        placeComparisonEnabled: Ref<boolean>
        vegetationEnabled: Ref<boolean>
        showPanel: () => void
        clearSearch: () => void
        endPicking: () => void
        focusComparison: () => void
    },
) {
    const { placeComparisonEnabled, vegetationEnabled, focusComparison } = options
    const { blocks, cancelledBlocks } = analysis
    const { requests, draft, place, hasFreePoint, pointReference, commitRadius } = primary
    const { radius, appliedRadius, realDate, loadBlock } = requests
    const { cancelSelectionCheck, clearPointDraft, validateSelection } = draft
    const { open: comparing, second: secondPlace } = comparison
    const { comparingFirstSelection, searchingSecond, pickingSecond, sharedComparisonZone, comparisonLabels,
        openComparisonBlocks, toggleComparisonBlock } = comparisonView
    const secondInput = comparison.state.input
    const secondQuery = ref('')
    const firstSummary = computed(() => placeComparisonSummary(blocks, appliedRadius.value, cancelledBlocks.value))
    const secondSummary = computed(() => secondInput.value
        ? placeComparisonSummary(comparison.state.blocks, secondInput.value.radius_m) : null)
    const comparisonRetryable = computed(() => {
        const retryable = (items: typeof blocks, partial = false, cancelled: readonly AnalysisBlockKey[] = []) => (['poi', 'satellite', 'air'] as const).filter(key =>
            (key !== 'satellite' || vegetationEnabled.value) && (cancelled.includes(key)
                || ['error', 'unavailable'].includes(items[key].phase)
                || key === 'poi' && partial && items.poi.phase === 'ready'))
        return {
            a: retryable(blocks, firstSummary.value.poi.hasErrors, cancelledBlocks.value),
            b: retryable(comparison.state.blocks, secondSummary.value?.poi.hasErrors),
        }
    })

    function comparisonCoordinates(point: AnalysisPoint) {
        return `${point.lat.toFixed(5)}, ${point.lon.toFixed(5)}`
    }
    const comparisonPointCoordinates = computed(() => ({
        a: hasFreePoint.value ? comparisonCoordinates(place.value) : null,
        b: secondPlace.value?.input.kind === 'point' ? comparisonCoordinates(secondPlace.value.point) : null,
    }))

    watch(secondQuery, () => {
        if (searchingSecond.value) cancelSelectionCheck()
    }, { flush: 'sync' })

    function confirmPending(action: 'analyze' | 'compare') {
        const point = draft.pendingPoint.value
        if (!point || draft.checkingSelection.value || (action === 'compare' && !placeComparisonEnabled.value)) return
        if (pickingSecond.value && comparingFirstSelection.value) {
            cancelSelectionCheck()
            primary.commitPoint(point)
            cancelSecondSelection()
            return
        }
        if (pickingSecond.value || (action === 'compare' && primary.hasSelection.value)) {
            const landmark = primary.pointLandmark(point)
            if (!pickingSecond.value) {
                pointReference.cancelTransition()
                clearPointDraft()
            }
            acceptSecond({ kind: 'point', lon: point.lon, lat: point.lat }, point, 'Точка на карте', landmark)
            return
        }
        cancelSelectionCheck()
        primary.commitPoint(point)
        if (action === 'compare') openComparison()
        else return 'focus-place'
    }

    function acceptLocalAddress(address: AnalysisAddress) {
        void primary.acceptLocalAddress(address, () => {
            if (comparingFirstSelection.value) cancelSecondSelection()
        })
    }
    function openComparison() {
        if (!placeComparisonEnabled.value) return
        comparisonView.openComparisonView()
        if (vegetationEnabled.value) comparison.editDate(realDate.value, { requireAvailable: false })
        if (sharedComparisonZone.value) comparison.editRadius(appliedRadius.value)
        options.showPanel()
    }
    function close() {
        if (pickingSecond.value || searchingSecond.value) cancelSecondSelection(false)
        comparisonView.clearComparisonView()
    }
    watch(placeComparisonEnabled, enabled => {
        if (enabled) return
        if (pickingSecond.value || searchingSecond.value) cancelSecondSelection(false)
        comparisonView.resetComparison()
    })
    function cancelSecondSelection(restoreFocus = true) {
        cancelSelectionCheck()
        if (pickingSecond.value) {
            pointReference.cancelTransition()
            clearPointDraft()
            options.endPicking()
        }
        comparisonView.endSelection()
        options.clearSearch()
        secondQuery.value = ''
        if (restoreFocus) focusComparison()
    }
    function acceptSecond(input: AnalysisPlace, point: AnalysisPoint, label: string, landmark: string | null = null) {
        const previous = secondInput.value
        const radius = sharedComparisonZone.value ? appliedRadius.value : previous?.radius_m ?? appliedRadius.value
        const date = realDate.value || null
        cancelSecondSelection(false)
        comparison.state.setSatelliteEnabled(vegetationEnabled.value)
        void comparison.choose({ input, point, label, landmark }, { radius, date })
        comparisonView.showNewPair(!!previous)
        options.showPanel()
    }
    function acceptSecondAddress(address: AnalysisAddress) {
        if (!comparing.value || !(searchingSecond.value || pickingSecond.value)) return
        if (comparingFirstSelection.value) { acceptLocalAddress(address); return }
        void validateSelection(address.object, () => {
            if (searchingSecond.value || pickingSecond.value) acceptSecond({ kind: 'address', address_id: address.id }, address.object, localAddressLabel(address.label, address.display))
        })
    }
    function changeComparisonRadius(side: ComparisonSide, value: number) {
        if (side === 'b') return comparison.editRadius(value)
        if (!Number.isFinite(value)) return
        const previous = appliedRadius.value
        radius.value = value
        commitRadius()
        if (vegetationEnabled.value && appliedRadius.value !== previous && blocks.satellite.phase !== 'loading') loadBlock('satellite')
    }
    function setSharedComparisonZone(enabled: boolean) {
        sharedComparisonZone.value = enabled
        if (enabled) comparison.editRadius(appliedRadius.value)
    }
    function retryComparison(side: ComparisonSide, block: AnalysisBlockKey) {
        if (side === 'b') comparison.retry(block)
        else loadBlock(block)
    }
    function syncComparisonRadius() {
        if (comparing.value && sharedComparisonZone.value) comparison.editRadius(appliedRadius.value)
    }

    function setSatelliteEnabled(enabled: boolean) {
        // Clearing the date of A synchronously updates B. Disable B first to avoid a redundant request.
        comparison.state.setSatelliteEnabled(enabled)
        requests.setSatelliteEnabled(enabled)
        if (enabled && secondPlace.value) comparison.retry('satellite')
        if (comparing.value && openComparisonBlocks.value.has('satellite') !== enabled) toggleComparisonBlock('satellite')
    }

    watch(place, () => {
        comparisonLabels.rename('a', '')
        if ((comparing.value || secondPlace.value) && !comparingFirstSelection.value) {
            cancelSecondSelection(false)
            comparisonView.resetComparison()
        }
    }, { flush: 'sync' })
    watch(realDate, date => {
        if (comparing.value) comparison.editDate(date, { requireAvailable: false })
    }, { flush: 'sync' })

    return {
        firstSummary, secondSummary, comparisonRetryable, comparisonPointCoordinates, secondQuery,
        acceptLocalAddress, acceptSecondAddress, confirmPending, cancelSecondSelection,
        openComparison, close, changeComparisonRadius, setSharedComparisonZone, retryComparison,
        setSatelliteEnabled, syncComparisonRadius,
    }
}
