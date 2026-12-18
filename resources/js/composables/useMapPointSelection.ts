import { computed, nextTick, useTemplateRef, type Ref } from 'vue'
import type { AnalysisPoint, MapDraft } from '@/place-analysis'
import { cityCenter, type usePrimarySelection } from './usePrimarySelection'
import type { useAnalysisSearch } from './useAnalysisSearch'
import type { useComparisonSession } from './useComparisonSession'
import type { useAnalysisSheet } from './useAnalysisSheet'

interface PointMap {
    focusMap(): void
    restorePendingPoint(): void
    showCity(point: AnalysisPoint): void
}

export function useMapPointSelection(
    primary: Pick<ReturnType<typeof usePrimarySelection>, 'draft' | 'pointReference' | 'commitPoint' | 'requests' | 'hasSelection'>,
    options: {
        mapRef: Readonly<Ref<PointMap | null>>
        sheet: Pick<ReturnType<typeof useAnalysisSheet>, 'beginPicking' | 'endPicking'>
        session: Pick<ReturnType<typeof useComparisonSession>, 'confirmPending' | 'cancelSecondSelection'>
        search: Pick<ReturnType<typeof useAnalysisSearch>, 'geocodingPreview' | 'geocodingStreetPreview' | 'clearSearchDraft' | 'previewGeocoding'>
        pickingSecond: Ref<boolean>
        draftAnalysisRadius: Ref<number>
        closeMenus: (entering: boolean) => void
        focusPlaceControl: () => void
    },
) {
    const { mapRef, sheet, session, search, pickingSecond, draftAnalysisRadius, closeMenus, focusPlaceControl } = options
    const { pointReference, commitPoint, hasSelection } = primary
    const { radius, appliedRadius } = primary.requests
    const { checkingSelection, pickMode, moveMode, movingPoint, pendingPoint, draftPreview,
        cancelSelectionCheck, clearPointDraft, startDraft, previewPoint, movePoint } = primary.draft
    const mapDraft = computed<MapDraft>(() => ({
        pendingPoint: search.geocodingPreview.value ?? pendingPoint.value ?? movingPoint.value,
        pendingDraggable: !!search.geocodingPreview.value || !!pendingPoint.value || moveMode.value,
        draftArea: draftPreview.value?.radius_m === draftAnalysisRadius.value ? draftPreview.value.analysis_area : null,
        moveMode: moveMode.value,
        draftMode: !!pendingPoint.value,
        pendingStreet: search.geocodingStreetPreview.value,
        pickMode: pickMode.value,
        checkingSelection: checkingSelection.value,
    }))
    const pointCard = useTemplateRef<{ focus(): void }>('pointCard')

    function enterPointMode(mode: 'pick' | 'move') {
        closeMenus(true)
        cancelSelectionCheck()
        pointReference.cancelTransition()
        search.clearSearchDraft()
        startDraft(mode)
        sheet.beginPicking()
        void nextTick(() => mapRef.value?.focusMap())
    }

    function onMapPoint(point: AnalysisPoint) {
        closeMenus(false)
        pointReference.cancelTransition()
        search.clearSearchDraft()
        search.previewGeocoding(null, false)
        void previewPoint(point, draftAnalysisRadius.value, () => {
            sheet.beginPicking()
            void nextTick(() => pointCard.value?.focus())
        }, () => mapRef.value?.restorePendingPoint())
    }

    function onPointDrag(point: AnalysisPoint) {
        if (!movingPoint.value) {
            onMapPoint(point)
            return
        }
        void movePoint(point, () => {
            commitPoint(point)
            void nextTick(focusPlaceControl)
        }, () => mapRef.value?.restorePendingPoint())
    }

    function returnToCity() {
        cancelSelectionCheck()
        if (moveMode.value || pendingPoint.value) clearPointDraft()
        sheet.endPicking()
        mapRef.value?.showCity(cityCenter)
    }

    function confirmPoint(action: 'analyze' | 'compare' = 'analyze') {
        if (session.confirmPending(action) === 'focus-place') void nextTick(focusPlaceControl)
    }

    function cancelPoint() {
        if (pickingSecond.value) { session.cancelSecondSelection(); return }
        if (hasSelection.value) radius.value = appliedRadius.value
        cancelSelectionCheck()
        pointReference.cancelTransition()
        clearPointDraft()
        sheet.endPicking()
        void nextTick(focusPlaceControl)
    }

    return { mapDraft, enterPointMode, onMapPoint, onPointDrag, returnToCity, confirmPoint, cancelPoint }
}
