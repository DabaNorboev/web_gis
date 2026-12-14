import { ref, shallowRef } from 'vue'
import { usePlaceMenu } from './usePlaceMenu'

export function useAnalysisHeader(sheetVisible: () => boolean, transitionPending: () => boolean) {
    const preferencesOpen = ref(false)
    const radiusOpen = ref(false)
    const radiusToggle = shallowRef<HTMLButtonElement | null>(null)
    const menu = usePlaceMenu(sheetVisible, transitionPending, () => {
        radiusOpen.value = false
        preferencesOpen.value = false
    })

    function closeHeaderPopovers(event: PointerEvent) {
        if (!(event.target instanceof Element)) return
        if (!event.target.closest('.pa-place-menu-anchor, .pa-sheet-place')) menu.placeMenuOpen.value = false
        if (!event.target.closest('.pa-radius')) radiusOpen.value = false
        if (!event.target.closest('.pa-preferences-control')) preferencesOpen.value = false
    }

    function closeRadius() {
        radiusOpen.value = false
        radiusToggle.value?.focus()
    }

    return { ...menu, radiusToggle, preferencesOpen, radiusOpen, closeRadius, closeHeaderPopovers }
}
