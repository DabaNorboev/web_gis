<script setup lang="ts">
import { observationHour } from '@/utils/observationDate'
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { airDateLabel, airReadingLabel } from '@/utils/airObservation'
import type { AirObservation } from '@/types/placeAnalysis'

const props = defineProps<{ rows: AirObservation[]; selectedHour: string | null; label: string }>()
const emit = defineEmits<{ hour: [literal: string]; day: [date: string] }>()
const scaleNumber = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 15 })
const days = computed(() => {
    const groups = new Map<string, (AirObservation | null)[]>()
    for (const row of props.rows) {
        const date = row.observed_at_raw.slice(0, 10)
        if (!groups.has(date)) groups.set(date, Array(24).fill(null))
        groups.get(date)![Number(row.observed_at_raw.slice(11, 13))] = row
    }
    return [...groups].reverse()
})
const scale = computed(() => {
    const values = props.rows.flatMap(row => row.value === null ? [] : [row.value])
    if (!values.length) return null
    return { low: Math.min(...values), high: Math.max(...values) }
})
function intensity(row: AirObservation) {
    if (row.value === null || !scale.value) return undefined
    const { low, high } = scale.value
    const fraction = high === low ? 0.5 : (row.value - low) / (high - low)
    return { '--strength': (15 + 85 * fraction) + '%' }
}
function describe(row: AirObservation) {
    return observationHour(row.observed_at_raw) + ' · ' + props.label + ' ' + airReadingLabel(row) + (row.value === null ? '' : ' мкг/м³')
}
const preview = shallowRef<{ row: AirObservation; cell: HTMLElement; left: number; top: number; above: boolean } | null>(null)
function show(event: Event, row: AirObservation) {
    const cell = event.currentTarget as HTMLElement
    preview.value = { cell, row, left: 0, top: 0, above: false }
    positionReading()
}
function positionReading() {
    if (!preview.value) return
    const { cell, row } = preview.value
    const rect = cell.getBoundingClientRect()
    const frame = cell.closest('.pa-heat__scroll')!.getBoundingClientRect()
    if (rect.bottom <= frame.top || rect.top >= frame.bottom || rect.right <= frame.left || rect.left >= frame.right) {
        preview.value = null
        return
    }
    const margin = Math.min(148, window.innerWidth / 2)
    const left = Math.max(margin, Math.min(window.innerWidth - margin, rect.left + rect.width / 2))
    preview.value = { cell, row, left, above: rect.top > 92, top: rect.top > 92 ? rect.top - 8 : rect.bottom + 8 }
}
window.addEventListener('scroll', positionReading, true)
window.addEventListener('resize', positionReading)
onBeforeUnmount(() => {
    window.removeEventListener('scroll', positionReading, true)
    window.removeEventListener('resize', positionReading)
})
const chosen = computed(() => props.rows.find(row => row.observed_at_raw === props.selectedHour))
const tabStop = computed(() => chosen.value ?? props.rows.at(-1))
watch(() => props.rows, () => { preview.value = null })
function dismissReading(event: KeyboardEvent) {
    if (!preview.value) return
    event.stopPropagation()
    preview.value = null
}
function navigate(event: KeyboardEvent, row: AirObservation) {
    const step: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowUp: 24, ArrowDown: -24 }
    const offset = step[event.key]
    if (!offset) return
    event.preventDefault()
    const next = props.rows[props.rows.indexOf(row) + offset]
    const table = (event.currentTarget as HTMLElement).closest('table')
    if (next) table?.querySelector<HTMLButtonElement>(`[data-hour="${next.observed_at_raw}"]`)?.focus()
}
</script>

<template>
    <div class="pa-heat">
        <p v-if="!scale" class="pa-note">В этом периоде нет числовых значений. Проверьте другой период или откройте таблицу пропусков.</p>
        <div v-else class="pa-heat__legend">
            <span>
                {{ scaleNumber.format(scale.low) }}
                <template v-if="scale.low !== scale.high">
                    <span class="pa-heat__gradient" aria-hidden="true"></span>{{ scaleNumber.format(scale.high) }}
                </template>
                мкг/м³
            </span>
            <span><span class="pa-heat__missing" aria-hidden="true"></span>Пропуск</span>
        </div>
        <Teleport to=".pa-page">
            <p v-if="preview" class="pa-heat__reading" aria-hidden="true"
                :style="{ left: preview.left + 'px', top: preview.top + 'px', transform: preview.above ? 'translate(-50%, -100%)' : 'translateX(-50%)' }">
                {{ describe(preview.row) }}
            </p>
        </Teleport>
        <div class="pa-heat__scroll" :style="{ '--heat-days': days.length }" @keydown.esc="dismissReading" @pointerleave="preview = null" @focusout="preview = null">
            <table>
                <caption class="sr-only">{{ label }} по дням и часам источника</caption>
                <thead><tr><th scope="col">Дата</th><th v-for="h in 24" :key="h" scope="col">{{ h - 1 }}</th></tr></thead>
                <tbody>
                    <tr v-for="[date, hours] in days" :key="date">
                        <th scope="row"><button type="button" :aria-label="'График за ' + airDateLabel(date)" @click="emit('day', date)">{{ airDateLabel(date, false) }}</button></th>
                        <td v-for="(row, h) in hours" :key="h">
                            <button v-if="row" type="button" :data-hour="row.observed_at_raw" :aria-label="describe(row)"
                                :aria-pressed="selectedHour === row.observed_at_raw" :tabindex="tabStop === row ? 0 : -1"
                                :class="{ 'is-missing': row.value === null }" :style="intensity(row)"
                                @pointerenter="show($event, row)" @pointerleave="preview = null" @focus="show($event, row)" @keydown="navigate($event, row)"
                                @click="emit('hour', row.observed_at_raw)"></button>
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
    </div>
</template>
