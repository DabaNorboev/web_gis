import { computed, shallowRef, type Ref } from 'vue'
import type { AnalysisPoint } from '@/place-analysis'
import type { SelectionPreview } from '@/api/placeAnalysis'
import { useSelectionCheck } from './useSelectionCheck'

type Draft =
    | { mode: 'idle' | 'pick' | 'move' }
    | { mode: 'preview'; point: AnalysisPoint; preview: SelectionPreview | null }

export function usePointDraft(place: Ref<AnalysisPoint>) {
    const draft = shallowRef<Draft>({ mode: 'idle' })
    const check = useSelectionCheck()
    const pickMode = computed(() => draft.value.mode === 'pick')
    const moveMode = computed(() => draft.value.mode === 'move')
    const movingPoint = computed(() => moveMode.value ? { lon: place.value.lon, lat: place.value.lat } : null)
    const pendingPoint = computed(() => draft.value.mode === 'preview' ? draft.value.point : null)
    const draftPreview = computed(() => draft.value.mode === 'preview' ? draft.value.preview : null)
    const drafting = computed(() => draft.value.mode !== 'idle')

    function startDraft(mode: 'pick' | 'move' | 'idle') {
        check.cancelSelectionCheck()
        draft.value = { mode }
    }

    function previewPoint(point: AnalysisPoint, radius: number, ready: () => void, restore: () => void) {
        return check.validateSelection(point, preview => {
            draft.value = { mode: 'preview', point, preview }
            ready()
        }, { previewRadius: radius, reject: pendingPoint.value ? restore : undefined })
    }

    function refreshPreview(radius: number) {
        const point = pendingPoint.value
        if (!point) return
        const current = check.checking.value
        // Only supersede a radius refresh for this draft, never an address or a new drag.
        if (current && (current.point !== point || current.previewRadius === undefined || current.previewRadius === radius)) return
        if (draftPreview.value?.radius_m === radius) {
            check.cancelSelectionCheck()
            return
        }
        return check.validateSelection(point, preview => {
            draft.value = { mode: 'preview', point, preview }
        }, { previewRadius: radius })
    }

    function movePoint(point: AnalysisPoint, commit: () => void, restore: () => void) {
        if (!moveMode.value) return
        if (point.lon === place.value.lon && point.lat === place.value.lat) {
            check.cancelSelectionCheck()
            restore()
            return
        }
        return check.validateSelection(point, commit, { reject: restore })
    }

    return {
        checkingSelection: check.checkingSelection, showSelectionProgress: check.showSelectionProgress, selectionIssue: check.selectionIssue,
        cancelSelectionCheck: check.cancelSelectionCheck, validateSelection: check.validateSelection,
        pickMode, moveMode, movingPoint, pendingPoint, draftPreview, drafting,
        startDraft, clearPointDraft: () => startDraft('idle'), previewPoint, refreshPreview, movePoint,
    }
}
