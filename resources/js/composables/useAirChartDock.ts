import { computed, nextTick, ref, useTemplateRef, type Ref } from 'vue'

export function useAirChartDock(mobile: Readonly<Ref<boolean>>, restoreInlineChart: () => void) {
    const chartDocked = ref(false)
    const inlineAirHistory = useTemplateRef<HTMLElement>('inlineAirHistory')
    const airDockContent = useTemplateRef<HTMLElement>('airDockContent')
    const desktopChartDocked = computed(() => chartDocked.value && !mobile.value)
    const chartTarget = computed(() => desktopChartDocked.value ? '#pa-air-dock' : inlineAirHistory.value)
    function toggleChartDock() {
        chartDocked.value = !chartDocked.value
        if (!chartDocked.value) {
            restoreInlineChart()
        }
        // Moving a focused button between DOM containers can drop focus.
        void nextTick(() => {
            const toggle = document.getElementById('pa-air-dock-toggle')
            toggle?.focus({ preventScroll: chartDocked.value })
            if (chartDocked.value && airDockContent.value) {
                const scrollArea = airDockContent.value.querySelector<HTMLElement>('.pa-station-detail__body')
                if (scrollArea) scrollArea.scrollTop = 0
            }
        })
    }
    return { desktopChartDocked, chartTarget, toggleChartDock }
}
