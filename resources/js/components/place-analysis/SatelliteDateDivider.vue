<script setup lang="ts">
import { formatObservationDate } from '@/utils/satellite'

const props = defineProps<{ earlier: string; later: string; position: number; fraction: number; bounds: readonly [number, number] }>()
const emit = defineEmits<{ slide: [value: number]; close: [] }>()

function startDrag(event: PointerEvent) {
    if (event.button !== 0 || !event.isPrimary) return
    const handle = event.currentTarget as HTMLInputElement
    handle.focus({ preventScroll: true })
    handle.setPointerCapture(event.pointerId)
    event.preventDefault()
}
function drag(event: PointerEvent) {
    const handle = event.currentTarget as HTMLInputElement
    if (!handle.hasPointerCapture(event.pointerId)) return
    const map = handle.closest('.pa-ndvi-divider')?.getBoundingClientRect()
    if (!map?.width) return
    const [left, right] = props.bounds
    const fraction = (event.clientX - map.left) / map.width
    emit('slide', Math.round(Math.max(0, Math.min(1, (fraction - left) / (right - left))) * 100))
}
</script>

<template>
    <div class="pa-ndvi-divider" :style="{ '--pa-ndvi-split': `${fraction * 100}%` }">
        <div class="pa-ndvi-divider__dates" aria-hidden="true">
            <span>Слева: {{ formatObservationDate(earlier) }}</span>
            <span>Справа: {{ formatObservationDate(later) }}</span>
        </div>
        <div class="pa-ndvi-divider__line" aria-hidden="true"></div>
        <label class="pa-ndvi-divider__handle">
            <span aria-hidden="true">↔</span>
            <input id="pa-ndvi-swipe-range" type="range" min="0" max="100" step="1" :value="position"
                aria-label="Шторка сравнения NDVI"
                :aria-valuetext="`Разделитель: ${position}% диапазона. Слева ${formatObservationDate(earlier)}, справа ${formatObservationDate(later)}`"
                @pointerdown="startDrag" @pointermove="drag"
                @input="emit('slide', Number(($event.target as HTMLInputElement).value))"
                @keydown.esc.stop.prevent="emit('close')">
        </label>
    </div>
</template>
