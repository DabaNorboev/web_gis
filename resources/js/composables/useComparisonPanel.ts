import { nextTick, ref, shallowRef, watch, type Ref } from 'vue'

type Panel = typeof import('@/components/place-analysis/PlaceComparisonPanel.vue')['default']

export function useComparisonPanel(open: Ref<boolean>) {
    const PlaceComparisonPanel = shallowRef<Panel>()
    const loadFailed = ref(false)

    function focusComparison() {
        void nextTick(() => document.getElementById('pa-comparison-title')?.focus({ preventScroll: true }))
    }

    watch(open, async (visible, _, onCleanup) => {
        if (!visible || PlaceComparisonPanel.value) return
        let current = true
        onCleanup(() => { current = false })
        loadFailed.value = false
        try {
            const panel = await import('@/components/place-analysis/PlaceComparisonPanel.vue')
            if (!current) return
            const restoreFocus = document.activeElement?.id === 'pa-comparison-title'
            PlaceComparisonPanel.value = panel.default
            if (restoreFocus) focusComparison()
        } catch {
            if (current) loadFailed.value = true
        }
    }, { immediate: true })

    return { PlaceComparisonPanel, loadFailed, focusComparison }
}
