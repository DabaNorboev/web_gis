import { nextTick, ref, shallowRef, useTemplateRef } from 'vue'

export function usePlaceMenu(
    sheetVisible: () => boolean,
    transitionPending: () => boolean,
    beforeOpen: () => void,
) {
    const placeButton = shallowRef<HTMLButtonElement | null>(null)
    const sheetPlaceButton = useTemplateRef<HTMLButtonElement>('sheetPlaceButton')
    const placeMenu = shallowRef<HTMLElement | null>(null)
    const placeMenuOpen = ref(false)
    let placeMenuFromSheet = false

    function focusPlaceControl() {
        const origin = placeMenuFromSheet && sheetVisible()
            ? sheetPlaceButton.value : placeButton.value
        origin?.focus({ preventScroll: true })
    }

    function closePlaceMenu() {
        placeMenuOpen.value = false
        focusPlaceControl()
    }

    function leavePlaceMenu(event: FocusEvent) {
        const target = event.relatedTarget
        if (!target && transitionPending()) return
        if (target === placeButton.value || target === sheetPlaceButton.value) return
        if (!(target instanceof Node) || !placeMenu.value?.contains(target)) {
            placeMenuOpen.value = false
        }
    }

    function togglePlaceMenu(fromSheet = false) {
        if (placeMenuOpen.value) {
            closePlaceMenu()
            return
        }
        placeMenuFromSheet = fromSheet
        beforeOpen()
        placeMenuOpen.value = true
        void nextTick(() => placeMenu.value?.focus({ preventScroll: true }))
    }

    return { placeButton, placeMenu, placeMenuOpen, focusPlaceControl, closePlaceMenu, leavePlaceMenu, togglePlaceMenu }
}
