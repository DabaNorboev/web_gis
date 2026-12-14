<script setup lang="ts">
import { computed } from 'vue'
import { shadowTimeLabel, type shadowDaylight } from '@/utils/buildingShadows'

defineProps<{ daylight: ReturnType<typeof shadowDaylight>; hint: string }>()
const buildingShadowsEnabled = defineModel<boolean>('enabled', { required: true })
const buildingShadowDate = defineModel<string>('date', { required: true })
const buildingShadowTime = defineModel<string>('time', { required: true })
const buildingShadowMinutes = computed({
    get: () => {
        const [hours, minutes] = buildingShadowTime.value.split(':').map(Number)
        return hours === undefined || minutes === undefined ? 720 : hours * 60 + minutes
    },
    set: value => { buildingShadowTime.value = shadowTimeLabel(value) },
})
</script>

<template>
    <label class="pa-layer-row">
        <input v-model="buildingShadowsEnabled" type="checkbox">
        <span>Тени от зданий</span>
    </label>
    <div v-if="buildingShadowsEnabled" class="pa-shadow-controls" role="group" aria-label="Дата и время теней">
        <label class="pa-map-theme">
            <span>Дата</span>
            <input v-model="buildingShadowDate" type="date" aria-label="Дата моделирования теней">
        </label>
        <label class="pa-map-theme">
            <span>Время (Красноярск)</span>
            <input v-model="buildingShadowTime" type="time" aria-label="Время моделирования теней">
        </label>
        <input v-model.number="buildingShadowMinutes" class="pa-shadow-range" type="range"
            min="0" max="1439" step="1" aria-label="Шкала времени теней" :aria-valuetext="buildingShadowTime">
        <small v-if="daylight" class="pa-shadow-daylight">
            <span>Восход ≈ {{ daylight.sunrise }}</span>
            <span>Закат ≈ {{ daylight.sunset }}</span>
        </small>
        <small v-if="hint" class="pa-layer-sub">{{ hint }}</small>
    </div>
</template>
