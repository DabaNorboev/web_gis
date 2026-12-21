<script setup lang="ts">
import { computed, ref, toRefs, useTemplateRef, watch } from 'vue'
import { observationHour } from '@/utils/observationDate'
import { ArrowLeft, ArrowRight } from '@lucide/vue'
import type { AirObservation } from '@/types/placeAnalysis'
import { airHourLabel as observationLabel, airReadingLabel as rowLabel } from '@/utils/airObservation'
import type { airChart } from '@/utils/airChart'

const props = defineProps<{
    rows: AirObservation[]
    comparedRows: AirObservation[]
    chart: ReturnType<typeof airChart>
    currentMetric: 'pm25' | 'pm10' | 'both'
    selectedHour: string | null
    vertical: boolean
    mobile: boolean
}>()
const emit = defineEmits<{ hour: [literal: string]; table: [] }>()
const { rows, comparedRows, vertical } = toRefs(props)
const comparisons = computed(() => props.currentMetric === 'both')
const metricLabel = computed(() => props.currentMetric === 'pm10' ? 'PM10' : 'PM2,5')
const axisNumber = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 3, notation: 'compact' })

const pointer = ref<{ index: number; x: number; y: number } | null>(null)
const tooltip = useTemplateRef<HTMLElement>('tooltip')
watch(tooltip, (element, _, onCleanup) => {
    if (!element) return
    const measure = () => element.style.setProperty('--tooltip-height', `${element.getBoundingClientRect().height}px`)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element, { box: 'border-box' })
    onCleanup(() => observer.disconnect())
}, { flush: 'post' })
const activeRow = computed(() => pointer.value && rows.value[pointer.value.index])
const activeComparison = computed(() => pointer.value && comparedRows.value[pointer.value.index])
const selectedIndex = computed(() => {
    if (!props.selectedHour) return rows.value.length - 1
    const index = rows.value.findIndex(row => row.observed_at_raw === props.selectedHour)
    if (index >= 0) return index
    const first = rows.value[0]
    return first && props.selectedHour < first.observed_at_raw ? -1 : rows.value.length
})
const panelIndex = computed(() => pointer.value?.index ?? selectedIndex.value)
const panelRow = computed(() => rows.value[panelIndex.value])
const panelComparison = computed(() => comparedRows.value[panelIndex.value])
const previousHour = computed(() => rows.value[selectedIndex.value - 1])
const nextHour = computed(() => rows.value[selectedIndex.value + 1])
function selectHour(row: AirObservation | undefined) {
    if (!row) return
    pointer.value = null
    emit('hour', row.observed_at_raw)
}
function reading(row: AirObservation) {
    return rowLabel(row) + (row.value === null ? '' : ' мкг/м³')
}
function hourButtonLabel(row: AirObservation, comparison?: AirObservation) {
    const hour = observationLabel(row.observed_at_raw)
    return comparison ? `${hour} · PM2,5 ${reading(row)} · PM10 ${reading(comparison)}` : `${hour} · ${reading(row)}`
}
const focusedIndex = ref<number | null>(null)
const tabIndex = computed(() => focusedIndex.value ?? (rows.value[selectedIndex.value] ? selectedIndex.value : rows.value.length - 1))
watch([rows, vertical], () => { pointer.value = null; focusedIndex.value = null })
const timeTicks = computed(() => {
    if (rows.value.length < 8) return []
    return [0.25, 0.5, 0.75].map(fraction => {
        const index = Math.floor(rows.value.length * fraction)
        return { time: rows.value[index]!.observed_at_raw, position: 100 * (index + 0.5) / rows.value.length }
    })
})

function readHour(event: PointerEvent) {
    if (props.mobile && event.pointerType === 'touch') {
        pointer.value = null
        return
    }
    const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
    if (bounds.width <= 0 || bounds.height <= 0) return
    const x = Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width))
    const y = Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    pointer.value = { index: Math.min(rows.value.length - 1, Math.floor((vertical.value ? 1 - y : x) * rows.value.length)), x, y }
}
function focusHour(event: FocusEvent, index: number) {
    focusedIndex.value = index
    if (!(event.currentTarget as HTMLElement).matches(':focus-visible')) return
    const position = (index + 0.5) / rows.value.length
    pointer.value = { index, x: vertical.value ? 0.5 : position, y: vertical.value ? 1 - position : 0.5 }
}
function moveHourFocus(event: KeyboardEvent) {
    const index = tabIndex.value
    const last = rows.value.length - 1
    const nextByKey: Partial<Record<string, number>> = {
        ArrowUp: Math.min(last, index + 1), ArrowDown: Math.max(0, index - 1),
        ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last,
    }
    const next = nextByKey[event.key]
    if (next === undefined) return
    event.preventDefault()
    const plot = event.currentTarget as HTMLElement
    plot.querySelectorAll('button')[next]?.focus()
}
function clearHour(event: PointerEvent) {
    if (event.pointerType !== 'touch') pointer.value = null
}
</script>

<template>
    <div v-if="mobile" class="pa-air-hour-picker" role="group" aria-label="Почасовые показания станции">
        <div class="pa-chart__reading" role="status">
            <template v-if="panelRow">
                <time :datetime="panelRow.observed_at_raw.replace(' ', 'T')">{{ observationHour(panelRow.observed_at_raw) }}</time>
                <strong><template v-if="comparisons">PM2,5 </template>{{ reading(panelRow) }}</strong>
                <strong v-if="panelComparison" class="pa-air-pm10-text">PM10 {{ reading(panelComparison) }}</strong>
            </template>
            <span v-else>Выбранный час вне периода графика</span>
        </div>
        <div class="pa-air-hour-picker__steps">
            <button class="pa-outline" type="button" :aria-disabled="!previousHour" @click="selectHour(previousHour)">
                <ArrowLeft :size="14" aria-hidden="true" /> Предыдущий час
            </button>
            <button class="pa-outline" type="button" :aria-disabled="!nextHour" @click="selectHour(nextHour)">
                Следующий час <ArrowRight :size="14" aria-hidden="true" />
            </button>
        </div>
        <button class="pa-air-hour-picker__table" type="button" @click="emit('table')">К таблице значений</button>
    </div>
    <div class="pa-chart" :class="{ 'is-vertical': vertical }">
        <span class="pa-chart__unit">мкг/м³</span>
        <div class="pa-chart__plot">
            <div class="pa-chart__scale" aria-hidden="true">
                <span v-for="(tick, index) in chart.ticks" :key="index">{{ axisNumber.format(tick) }}</span>
            </div>
            <div class="pa-chart__series">
                <div v-if="chart.ticks.length > 1" class="pa-chart__grid">
                    <span v-for="(_, index) in chart.ticks" :key="index"></span>
                </div>
                <div v-if="chart.valueCount || chart.comparisonCount" class="pa-chart__baseline" :style="vertical ? { left: chart.zero + '%' } : { bottom: chart.zero + '%' }"></div>
                <svg class="pa-air-lines" aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
                    <path :d="chart.primary.path" :class="{ 'is-pm10': currentMetric === 'pm10' }" />
                    <path v-if="comparisons" :d="chart.secondary.path" class="is-pm10" />
                </svg>
                <div class="pa-chart__bars" :style="{ [vertical ? 'gridTemplateRows' : 'gridTemplateColumns']: `repeat(${rows.length}, minmax(0, 1fr))` }"
                    role="group" :aria-label="comparisons ? 'Выбор часа PM2,5 и PM10' : `Выбор часа ${metricLabel}`" @keydown="moveHourFocus"
                    @pointermove="readHour" @pointerdown="readHour" @pointerleave="clearHour" @pointercancel="pointer = null">
                    <button v-for="(row, index) in rows" :key="row.observed_at_raw" type="button" class="pa-chart__bin"
                        :style="vertical ? { gridRow: rows.length - index } : undefined" :class="{ 'is-active': pointer?.index === index }" :data-missing-reason="row.missing_reason"
                        :tabindex="tabIndex === index ? 0 : -1" :aria-pressed="selectedHour === row.observed_at_raw"
                        :aria-label="hourButtonLabel(row, comparedRows[index])"
                        @focus="focusHour($event, index)" @blur="pointer = null" @click="emit('hour', row.observed_at_raw)">
                        <span v-for="(point, series) in [chart.primary.points[index], chart.secondary.points[index]]" :key="series"
                            v-show="point" class="pa-air-dot" :class="{ 'is-pm10': series || currentMetric === 'pm10' }"
                            :style="vertical ? { left: (point?.x ?? 0) + '%' } : { top: (point?.y ?? 0) + '%' }"></span>
                    </button>
                </div>
                <div v-if="!mobile && activeRow && pointer" ref="tooltip" class="pa-chart__reading" aria-hidden="true"
                    :class="{ 'is-left': pointer.x > 0.5, 'is-above': pointer.y > 0.5, 'is-comparing': comparisons }"
                    :style="{ '--pointer-x': `${pointer.x * 100}%`, '--pointer-y': `${pointer.y * 100}%` }">
                    <strong><template v-if="comparisons">PM2,5 </template>{{ reading(activeRow) }}</strong>
                    <strong v-if="activeComparison" class="pa-air-pm10-text">PM10 {{ reading(activeComparison) }}</strong>
                    <time :datetime="activeRow.observed_at_raw.replace(' ', 'T')">{{ observationHour(activeRow.observed_at_raw) }}</time>
                </div>
            </div>
            <div class="pa-chart__labels" aria-hidden="true">
                <span>{{ observationLabel(rows[0]!.observed_at_raw, false) }}</span>
                <span v-for="tick in timeTicks" :key="tick.time" class="pa-chart__tick" :style="vertical ? { bottom: tick.position + '%' } : { left: tick.position + '%' }">
                    {{ observationLabel(tick.time, false) }}
                </span>
                <span v-if="rows.length > 1">{{ observationLabel(rows.at(-1)!.observed_at_raw, false) }}</span>
            </div>
        </div>
    </div>
</template>
