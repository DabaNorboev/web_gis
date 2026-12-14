import { computed, nextTick, ref, useTemplateRef, watch, type Ref } from 'vue'
import type { useAnalysisSheet } from '@/composables/useAnalysisSheet'

export function useSheetLayout(
    sheet: ReturnType<typeof useAnalysisSheet>,
    sheetHidden: Readonly<Ref<boolean>>,
    hasSelection: Readonly<Ref<boolean>>,
    focusMap: () => void,
) {
    const { mobile, position: sheetPosition } = sheet
    const sheetPanel = useTemplateRef<HTMLElement>('sheetPanel')
    const sheetHandle = useTemplateRef<HTMLButtonElement>('sheetHandle')
    const moveHint = useTemplateRef<HTMLElement>('moveHint')
    const sheetClosed = computed(() => mobile.value && sheetPosition.value === 'collapsed')
    const sheetLabels = { collapsed: 'свёрнута', half: 'наполовину открыта', full: 'открыта полностью' }
    const sheetAction = computed(() => sheetPosition.value === 'full' ? 'Показать карту'
        : sheetPosition.value === 'half' ? 'Развернуть' : hasSelection.value ? 'Показать результаты' : 'Выберите место')
    const sheetInset = ref(0)
    const mapOverlay = computed(() => moveHint.value ?? (sheetHidden.value ? null : sheetPanel.value))

    function mapBottomInset() {
        return mobile.value ? mapOverlay.value?.offsetHeight ?? 0 : 0
    }

    watch([mobile, mapOverlay], ([isMobile, element], _, onCleanup) => {
        sheetInset.value = mapBottomInset()
        if (!isMobile || !element) return
        const observer = new ResizeObserver(() => { sheetInset.value = mapBottomInset() })
        observer.observe(element)
        onCleanup(() => observer.disconnect())
    }, { flush: 'post' })

    const sidebarCollapsed = ref(false)
    const sidebarHidden = computed(() => !mobile.value && sidebarCollapsed.value)
    const sidebarAction = computed(() => sidebarHidden.value ? 'Показать панель анализа' : 'Свернуть панель анализа')

    function skipToResults(event: MouseEvent) {
        if (!mobile.value) {
            if (sidebarHidden.value) {
                event.preventDefault()
                sidebarCollapsed.value = false
                void nextTick(() => sheetPanel.value?.focus({ preventScroll: true }))
            }
            return
        }
        event.preventDefault()
        if (sheetHidden.value) {
            focusMap()
            return
        }
        sheet.open()
        void nextTick(() => sheetHandle.value?.focus({ preventScroll: true }))
    }

    function showMapAndFocus() {
        sheet.showMap()
        sheetHandle.value?.focus({ preventScroll: true })
    }

    function openResults() {
        if (!mobile.value) sidebarCollapsed.value = false
        sheet.open()
    }

    function collapseSheet(event: KeyboardEvent) {
        if (!mobile.value || event.defaultPrevented || sheetClosed.value || sheetHidden.value) return
        sheetPosition.value = 'collapsed'
        sheetHandle.value?.focus({ preventScroll: true })
    }
    function revealMobileMap() {
        if (mobile.value && sheetPosition.value === 'full') showMapAndFocus()
    }

    return {
        sidebarCollapsed, sidebarHidden, sidebarAction, skipToResults, showMapAndFocus, openResults,
        sheetClosed, sheetLabels, sheetAction, sheetInset,
        mapBottomInset, collapseSheet, revealMobileMap,
    }
}
