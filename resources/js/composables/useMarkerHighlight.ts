import { computed, ref, watch, type WatchSource } from 'vue'

export function useMarkerHighlight(resetOn: WatchSource[]) {
    const pointer = ref<string | null>(null)
    const focus = ref<string | null>(null)
    const highlighted = computed(() => pointer.value ?? focus.value)

    function highlight(id: string | null, origin: 'pointer' | 'focus') {
        if (origin === 'pointer') pointer.value = id
        else focus.value = id
    }

    watch(resetOn, () => {
        pointer.value = null
        focus.value = null
    })
    return { highlighted, highlight }
}

export function linkMarkerHighlight(element: HTMLElement, id: string, highlight: ReturnType<typeof useMarkerHighlight>['highlight']) {
    element.addEventListener('pointerenter', () => highlight(id, 'pointer'))
    element.addEventListener('pointerleave', () => highlight(null, 'pointer'))
    element.addEventListener('focus', () => highlight(id, 'focus'))
    element.addEventListener('blur', () => highlight(null, 'focus'))
}
