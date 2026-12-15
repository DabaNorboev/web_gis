import { createLatestRequest } from '@/api/latestRequest'
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { checkPlaceServiceArea, type SelectionPreview } from '@/api/placeAnalysis'
import { ApiRequestError } from '@/api/errors'
import type { AnalysisPoint } from '@/place-analysis'

export function useSelectionCheck() {
    const checking = shallowRef<{ point: AnalysisPoint; previewRadius?: number } | null>(null)
    const checkingSelection = computed(() => checking.value !== null)
    const selectionIssue = ref<'outside' | 'timeout' | 'unavailable' | null>(null)
    const request = createLatestRequest(8_000)
    const showSelectionProgress = ref(false)
    watch(checking, (current, _, onCleanup) => {
        showSelectionProgress.value = false
        if (!current) return
        const timer = setTimeout(() => { showSelectionProgress.value = true }, 400)
        onCleanup(() => clearTimeout(timer))
    }, { flush: 'sync' })

    function cancelSelectionCheck() {
        request.cancel()
        checking.value = null
        selectionIssue.value = null
    }

    function validateSelection(point: AnalysisPoint, select: (preview: SelectionPreview | null) => void,
        { previewRadius, reject }: { previewRadius?: number; reject?: () => void } = {}) {
        selectionIssue.value = null
        checking.value = { point, previewRadius }
        return request.run(
            signal => checkPlaceServiceArea(point, signal, previewRadius),
            select,
            error => {
                selectionIssue.value = error instanceof ApiRequestError && error.code === 'OUTSIDE_SERVICE_AREA' ? 'outside'
                    : error instanceof ApiRequestError && error.kind === 'timeout' ? 'timeout' : 'unavailable'
                reject?.()
            },
            () => { checking.value = null },
        )
    }

    onBeforeUnmount(cancelSelectionCheck)
    return { checking, checkingSelection, showSelectionProgress, selectionIssue, cancelSelectionCheck, validateSelection }
}
