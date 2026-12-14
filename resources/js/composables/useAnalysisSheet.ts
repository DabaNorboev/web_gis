import { onBeforeUnmount, onMounted, ref } from 'vue'

const positions = ['collapsed', 'half', 'full'] as const
type SheetPosition = typeof positions[number]

export function useAnalysisSheet() {
    const mobile = ref(false)
    const position = ref<SheetPosition>('collapsed')
    const dragHeight = ref<number | null>(null)
    let beforePicking: SheetPosition | null = null
    let returnToFull = false
    let media: MediaQueryList | undefined
    let gesture: { id: number; y: number; height: number } | null = null

    function updateMedia() {
        mobile.value = !!media?.matches
    }
    onMounted(() => {
        media = window.matchMedia('(max-width: 820px)')
        updateMedia()
        media.addEventListener('change', updateMedia)
    })
    onBeforeUnmount(() => media?.removeEventListener('change', updateMedia))

    function open() {
        beforePicking = null
        returnToFull = false
        if (position.value === 'collapsed') position.value = 'half'
    }

    function beginPicking() {
        returnToFull = false
        beforePicking ??= position.value
        position.value = 'collapsed'
    }

    function endPicking() {
        if (beforePicking) position.value = beforePicking
        beforePicking = null
    }

    function step(change: number) {
        returnToFull = false
        position.value = positions[Math.min(2, Math.max(0, positions.indexOf(position.value) + change))]!
    }

    function cycle() {
        if (position.value === 'full') {
            showMap()
            return
        }
        if (position.value === 'collapsed' && returnToFull) {
            returnToFull = false
            position.value = 'full'
            return
        }
        position.value = positions[(positions.indexOf(position.value) + 1) % positions.length]!
    }

    function showMap() {
        returnToFull = position.value === 'full'
        position.value = 'collapsed'
    }

    function keydown(event: KeyboardEvent) {
        if (event.key === 'ArrowUp') step(1)
        else if (event.key === 'ArrowDown') step(-1)
        else if (event.key === 'Home' || event.key === 'Escape' || event.key === 'End') {
            returnToFull = false
            position.value = event.key === 'End' ? 'full' : 'collapsed'
        }
        else return
        event.preventDefault()
    }

    function pointerDown(event: PointerEvent) {
        if (!event.isPrimary || event.button !== 0) return
        const handle = event.currentTarget as HTMLButtonElement
        gesture = { id: event.pointerId, y: event.clientY, height: handle.parentElement?.offsetHeight ?? 0 }
        handle.focus({ preventScroll: true })
        handle.setPointerCapture(event.pointerId)
    }

    function pointerMove(event: PointerEvent) {
        if (gesture?.id !== event.pointerId) return
        const distance = gesture.y - event.clientY
        if (dragHeight.value !== null || Math.abs(distance) >= 4) dragHeight.value = gesture.height + distance
    }

    function pointerEnd(event: PointerEvent) {
        if (gesture?.id !== event.pointerId) return
        const distance = event.clientY - gesture.y
        gesture = null
        dragHeight.value = null
        if (event.type === 'pointerup') {
            if (Math.abs(distance) >= 28) step(distance < 0 ? 1 : -1)
            else if (Math.abs(distance) < 4) cycle()
        }
    }

    return { mobile, position, dragHeight, open, beginPicking, endPicking, cycle, showMap, keydown, pointerDown, pointerMove, pointerEnd }
}
