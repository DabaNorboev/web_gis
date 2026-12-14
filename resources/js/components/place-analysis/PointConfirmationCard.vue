<script setup lang="ts">
import { useTemplateRef } from 'vue'
import { ArrowLeftRight, X } from '@lucide/vue'
import UiIconButton from '@/components/ui/UiIconButton.vue'
import PointAddressReference from './PointAddressReference.vue'
import type { AnalysisPoint } from '@/place-analysis'
import type { useAnalysisPointAddress } from '@/composables/useAnalysisPointAddress'

const props = defineProps<{
    pendingPoint: AnalysisPoint
    draftAnalysisRadius: number
    checkingSelection: boolean
    pointReference: ReturnType<typeof useAnalysisPointAddress>
    target: string | null
    allowCompare: boolean
    replaceLabel: string | null
}>()
const emit = defineEmits<{ cancel: []; confirm: ['analyze' | 'compare'] }>()
const { candidates: pointCandidates, status: pointStatus, transitionPending, transitionError } = props.pointReference
const confirmPointButton = useTemplateRef<HTMLButtonElement>('confirmPointButton')
defineExpose({ focus: () => confirmPointButton.value?.focus({ preventScroll: true }) })

function formatCoord(value: number) {
    return value.toFixed(4)
}
</script>

<template>
    <div class="pa-point-card" role="dialog" aria-label="Подтвердите точку" @keydown.esc.stop="emit('cancel')">
        <div class="pa-point-card__head">
            <strong>Подтвердите точку</strong>
            <UiIconButton class="pa-point-cancel" label="Отмена" title="Отмена" :icon="X" :size="17" @click="emit('cancel')" />
        </div>
        <p>Координаты: {{ formatCoord(pendingPoint.lat) }}, {{ formatCoord(pendingPoint.lon) }}</p>
        <p class="pa-point-card__radius">Радиус {{ draftAnalysisRadius }} м</p>
        <PointAddressReference :candidates="pointCandidates" :status="pointStatus" :transition-pending="transitionPending"
            :transition-error="transitionError" @analyze="pointReference.analyzeAddress">
            <template #point>
                <button ref="confirmPointButton" class="pa-primary" type="button" :disabled="checkingSelection" @click="emit('confirm', 'analyze')">{{ target ? `Использовать точку для ${target}` : 'Использовать точку' }}</button>
            </template>
        </PointAddressReference>
        <button v-if="allowCompare" class="pa-outline pa-point-compare" type="button" :disabled="checkingSelection"
            @click="emit('confirm', 'compare')"><ArrowLeftRight :size="15" aria-hidden="true" />{{ replaceLabel ? `Заменить место ${replaceLabel} в сравнении` : 'Добавить в сравнение' }}</button>
    </div>
</template>
