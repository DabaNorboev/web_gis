<script setup lang="ts">
import { observationHour } from '@/utils/observationDate'
import { computed, onMounted, ref, useTemplateRef, watch } from 'vue'
import { ArrowLeft, ArrowRight } from '@lucide/vue'
import type { AirSnapshotState } from '@/composables/useAirSnapshotRequest'
import { airDateLabel as dateLabel, airHourLabel as observationLabel, airReadingLabel as rowLabel, airStationDistanceLabel } from '@/utils/airObservation'
import { airChart } from '@/utils/airChart'
import AirHeatmap from './AirHeatmap.vue'
import type { AirRange, AirDailyHistory, AirObservation, AirStationHistory, AnalysisStation } from '@/types/placeAnalysis'
import PlaceAnalysisDailyAir from '@/components/place-analysis/PlaceAnalysisDailyAir.vue'

const props = defineProps<{
    station: AnalysisStation
    state: AirSnapshotState<AirStationHistory>
    dailyState: AirSnapshotState<AirDailyHistory>
    selectedHour: string | null
    docked: boolean
    mobile: boolean
}>()
const emit = defineEmits<{ retry: []; 'retry-daily': []; 'toggle-dock': []; hour: [literal: string] }>()
const range = defineModel<AirRange>('range', { required: true })
const stationHeading = ref<HTMLHeadingElement | null>(null)
onMounted(() => {
    // The async panel can mount after the selected row has been removed.
    if (document.activeElement === document.body || document.activeElement?.matches('.pa-station.is-selected')) {
        stationHeading.value?.focus({ preventScroll: true })
    }
})
const axisNumber = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 3, notation: 'compact' })
const releaseTime = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Krasnoyarsk' })
const releaseUtc = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'short', timeStyle: 'short', timeZone: 'UTC' })

// The API returns one ordered bin per hour up to the exclusive archive end.
const metric = ref<'pm25' | 'pm10' | 'both'>('pm25')
type View = 'auto' | 'horizontal' | 'vertical' | 'heat'
const main = useTemplateRef<HTMLElement>('main')
const narrow = ref(true)
watch(main, (element, _, cleanup) => {
    if (!element) return
    const resize = new ResizeObserver(([entry]) => { if (entry) narrow.value = entry.contentRect.width < (props.mobile ? 460 : 360) })
    resize.observe(element)
    cleanup(() => resize.disconnect())
}, { flush: 'post' })
const preferenceKey = computed(() => 'placelens:air-view:' + (range.value === 'month' ? 'month' : 'short'))
const preference = ref<View>('auto')
watch(preferenceKey, key => {
    preference.value = 'auto'
    try {
        const saved = localStorage.getItem(key)
        if (saved === 'horizontal' || saved === 'vertical' || saved === 'heat') preference.value = saved
    } catch { /* Storage is optional. */ }
}, { immediate: true })
function saveView() {
    try { localStorage.setItem(preferenceKey.value, preference.value) } catch { /* Keep this session's selection. */ }
}
const view = computed(() => preference.value !== 'auto' ? preference.value
    : range.value === 'month' ? 'heat' : narrow.value ? 'vertical' : 'horizontal')
const day = ref('')
const vertical = computed(() => view.value === 'vertical' || (!!day.value && narrow.value))
// Only reveal the chart while focus is still on the station the user just chose.
watch([main, vertical], ([element, isVertical]) => {
    if (!element || isVertical || props.mobile || props.docked || document.activeElement !== stationHeading.value) return
    element.querySelector('.pa-chart')?.scrollIntoView({ block: 'nearest' })
}, { flush: 'post' })
watch([view, range, () => props.station.id, () => props.state], () => { day.value = '' })
const heat = computed(() => view.value === 'heat' && !day.value)
const heatMetric = ref<'pm25' | 'pm10'>('pm25')
watch(view, active => { if (active === 'heat') heatMetric.value = metric.value === 'pm10' ? 'pm10' : 'pm25' })
const pm10Archive = computed(() => props.state.phase === 'ready' ? props.state.data.pm10_rows ?? [] : [])
const hasPm10 = computed(() => pm10Archive.value.some(row => row.value !== null))
const currentMetric = computed(() => !hasPm10.value ? 'pm25' : view.value === 'heat' ? heatMetric.value : metric.value)
function chooseMetric(value: 'pm25' | 'pm10') {
    if (view.value === 'heat') heatMetric.value = value
    else metric.value = value
}
const metricLabel = computed(() => currentMetric.value === 'pm10' ? 'PM10' : 'PM2,5')
const comparisons = computed(() => currentMetric.value === 'both')
const archiveRows = computed(() => props.state.phase !== 'ready' ? []
    : currentMetric.value === 'pm10' ? pm10Archive.value : props.state.data.rows)
const inRange = (series: AirObservation[]) => {
    const period = range.value === 'recent' ? series.slice(-48) : series
    return day.value ? period.filter(row => row.observed_at_raw.startsWith(day.value)) : period
}
const rows = computed(() => inRange(archiveRows.value))
const comparedRows = computed(() => comparisons.value ? inRange(pm10Archive.value) : [])
watch(() => props.station.id, () => { metric.value = 'pm25'; heatMetric.value = 'pm25' })
const latest = computed(() => archiveRows.value.filter(row => row.value !== null).at(-1))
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
const valuesTable = useTemplateRef<HTMLDetailsElement>('valuesTable')
function selectHour(row: AirObservation | undefined) {
    if (!row) return
    pointer.value = null
    emit('hour', row.observed_at_raw)
}
function openValuesTable() {
    const table = valuesTable.value
    if (!table) return
    table.open = true
    table.querySelector('summary')?.focus()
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
watch([rows, view], () => { pointer.value = null; focusedIndex.value = null })

const archivePeriod = computed(() => formatPeriod(archiveRows.value, false))
const selectedPeriod = computed(() => formatPeriod(rows.value, true))
const plurals = new Intl.PluralRules('ru')
const coverage = computed(() => {
    const count = rows.value.length
    const expected = day.value ? 24 : range.value === 'recent' ? 48 : range.value === 'month' ? 720 : 168
    const notes: string[] = []
    if (count < expected) notes.push(`Доступно ${count} из ${expected} ч`)
    function gaps(values: number, label: string) {
        const missing = count - values
        if (!missing) return
        const form = plurals.select(missing)
        const noun = form === 'one' ? 'пропуск' : form === 'few' ? 'пропуска' : 'пропусков'
        notes.push(`${comparisons.value ? label + ' ' : ''}${missing} ${noun}`)
    }
    gaps(chart.value.valueCount, metricLabel.value)
    if (comparisons.value) gaps(chart.value.comparisonCount, 'PM10')
    return notes.join(' · ')
})
const timeTicks = computed(() => {
    if (rows.value.length < 8) return []
    return [0.25, 0.5, 0.75].map(fraction => {
        const index = Math.floor(rows.value.length * fraction)
        return { time: rows.value[index]!.observed_at_raw, position: 100 * (index + 0.5) / rows.value.length }
    })
})

const chart = computed(() => airChart(rows.value, comparedRows.value, vertical.value))
function formatPeriod(series: AirObservation[], withTime: boolean) {
    const first = series[0]?.observed_at_raw
    const last = series.at(-1)?.observed_at_raw
    if (!first || !last) return ''
    const sameDate = first.slice(0, 10) === last.slice(0, 10)
    const differentYears = first.slice(0, 4) !== last.slice(0, 4)
    if (!withTime) {
        return sameDate ? dateLabel(last) : `${dateLabel(first, differentYears)} — ${dateLabel(last)}`
    }
    if (first === last) return observationLabel(last, false)
    if (sameDate) return `${observationLabel(first, false)}–${last.slice(11, 16)}`
    return `${observationLabel(first, differentYears)} — ${observationLabel(last, differentYears)}`
}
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
function retry() {
    stationHeading.value?.focus()
    emit('retry')
}
</script>

<template>
    <section class="pa-station-detail" aria-labelledby="pa-air-station">
        <div class="pa-station-detail__header">
            <div class="pa-station-detail__identity" :class="{ 'sr-only': !docked }">
                <h2 id="pa-air-station" ref="stationHeading" tabindex="-1">Станция «{{ station.name }}»</h2>
                <p class="pa-note" data-station-distance>{{ station.distance_m === null ? 'Расстояние до выбранного места неизвестно' : '· ' + airStationDistanceLabel(station.distance_m, true) + ' от выбранной точки' }}</p>
            </div>
            <button v-if="!mobile" id="pa-air-dock-toggle" class="pa-outline" type="button"
                :aria-label="docked ? 'Вернуть в боковую панель' : undefined" @click="emit('toggle-dock')">
                {{ docked ? 'В боковую панель' : 'Открыть график внизу' }}
            </button>
        </div>
        <div class="pa-station-detail__body">
            <div v-if="range !== 'daily'" class="pa-air-status" role="status">
                <p v-if="state.phase === 'loading'">Загрузка истории…</p>
                <p v-else-if="state.phase === 'snapshot-changed'">Локальный снимок изменился. Нажмите «Обновить» рядом со списком станций.</p>
                <p v-else-if="state.phase === 'error'">Не удалось загрузить историю станции.</p>
            </div>
            <button v-if="range !== 'daily' && state.phase === 'error'" class="pa-outline" type="button" @click="retry">Повторить загрузку истории</button>
            <div v-if="range === 'month' && state.phase !== 'ready'" class="pa-air-metrics">
                <p v-if="state.phase === 'error'" class="pa-note">Почасовой архив недоступен. Выберите другой период.</p>
                <button type="button" class="pa-outline" @click="range = 'recent'">48 часов</button>
                <button type="button" class="pa-outline" @click="range = 'daily'">Дневные средние</button>
            </div>
            <section v-if="state.phase === 'ready' || range === 'daily'" class="pa-history" aria-labelledby="pa-air-history">
                <div class="pa-history__overview">
                    <div v-if="state.phase === 'ready' && range !== 'daily'" class="pa-history__summary">
                        <div class="pa-air-latest">
                            <p>Последнее измерение станции · {{ metricLabel }}</p>
                            <template v-if="latest">
                                <strong>{{ rowLabel(latest) }} мкг/м³</strong>
                                <time class="pa-air-hour" :datetime="latest.observed_at_raw.replace(' ', 'T')">
                                    <span class="sr-only">Время по источнику: </span>{{ observationHour(latest.observed_at_raw) }}
                                </time>
                            </template>
                            <p v-else>У станции нет числовых значений в архиве.</p>
                        </div>
                    </div>
                    <div ref="main" class="pa-history__main">
                        <div class="pa-history__heading">
                            <div class="pa-history__title">
                                <h3 id="pa-air-history">{{ range === 'daily' ? 'История по дням' : comparisons ? 'История PM2,5 и PM10' : currentMetric === 'pm10' ? 'История PM10' : 'История PM2,5' }}</h3>
                                <p v-if="range !== 'daily' && selectedPeriod" class="pa-note">{{ selectedPeriod }}</p>
                                <p v-if="range !== 'daily' && coverage" class="pa-note pa-air-coverage" role="status">{{ coverage }}</p>
                            </div>
                            <select v-model="range" class="pa-outline"
                                :aria-label="comparisons ? 'Период общего графика' : currentMetric === 'pm10' ? 'Период графика PM10' : 'Период графика PM2,5'">
                                <option value="recent">48 часов</option>
                                <option value="archive">До 7 дней</option>
                                <option value="month">30 дней по часам</option>
                                <option value="daily">30 дней · средние</option>
                            </select>
                            <select v-if="range !== 'daily'" v-model="preference" class="pa-outline" aria-label="Вид графика" @change="saveView">
                                <option value="auto">Автоматически</option>
                                <option value="horizontal">Горизонтальная линия</option>
                                <option value="vertical">Вертикальная линия</option>
                                <option value="heat">Тепловая карта</option>
                            </select>
                        </div>
                        <PlaceAnalysisDailyAir v-if="range === 'daily'" :state="dailyState" @retry="emit('retry-daily')" />
                        <template v-else>
                            <button v-if="day" type="button" class="pa-outline" @click="day = ''">К тепловой карте · {{ dateLabel(day) }}</button>
                            <div v-if="hasPm10" class="pa-air-metrics" role="group" aria-label="Показатель графика">
                                <button type="button" class="pa-outline" :aria-pressed="currentMetric === 'pm25'" @click="chooseMetric('pm25')">PM2,5</button>
                                <button type="button" class="pa-outline" :aria-pressed="currentMetric === 'pm10'" @click="chooseMetric('pm10')">PM10</button>
                                <button v-if="view !== 'heat'" type="button" class="pa-outline" :aria-pressed="comparisons" @click="metric = 'both'">Вместе</button>
                                <div v-if="comparisons" class="pa-air-series-key" aria-label="Цвета рядов">
                                    <span>PM2,5</span><span>PM10</span>
                                </div>
                            </div>
                            <p v-if="range === 'month' && !hasPm10" class="pa-note">За эти даты нет числовых измерений PM10.</p>
                            <AirHeatmap v-if="heat" :rows="rows" :selected-hour="selectedHour" :label="metricLabel"
                                @hour="emit('hour', $event)" @day="day = $event" />
                            <div v-if="!heat && mobile && rows.length" class="pa-air-hour-picker" role="group" aria-label="Почасовые показания станции">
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
                                <button class="pa-air-hour-picker__table" type="button" @click="openValuesTable">К таблице значений</button>
                            </div>
                            <div v-if="!heat && rows.length" class="pa-chart" :class="{ 'is-vertical': vertical }">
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
                    </div>
                </div>
                <details v-if="range !== 'daily'" ref="valuesTable" class="pa-air-values">
                    <summary>Таблица значений</summary>
                    <div class="pa-air-values__scroll" role="region" aria-label="Почасовая таблица" tabindex="0">
                        <table>
                            <caption class="sr-only">Часовые значения {{ comparisons ? 'PM2,5 и PM10' : metricLabel }}. {{ station.name }}</caption>
                            <thead><tr><th scope="col">Время источника</th><th scope="col">{{ metricLabel }}, мкг/м³</th>
                                <th v-if="comparisons" scope="col">PM10, мкг/м³</th></tr></thead>
                            <tbody>
                                <tr v-for="(row, index) in rows" :key="row.observed_at_raw">
                                    <td>{{ observationLabel(row.observed_at_raw) }}</td><td>{{ rowLabel(row) }}</td>
                                    <td v-if="comparedRows[index]">{{ rowLabel(comparedRows[index]!) }}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </details>
            </section>
            <p class="pa-note">Источник: <a href="https://air.krasn.ru/" target="_blank" rel="noopener noreferrer">{{ station.source }}</a></p>
            <div v-if="state.phase === 'ready' && range !== 'daily'" class="pa-air-meta">
                <p v-if="archivePeriod" class="pa-note">Архив: {{ archivePeriod }}</p>
                <p class="pa-note">
                    Обновлено:
                    <time :datetime="state.data.last_success_at" :title="`${releaseUtc.format(new Date(state.data.last_success_at))} UTC`">
                        {{ releaseTime.format(new Date(state.data.last_success_at)) }} (Красноярск)
                    </time>
                </p>
            </div>
            <p class="pa-note">Значение в выбранной точке неизвестно. Часовой пояс исходных меток и контроль качества неизвестны.</p>
            <p class="pa-note">{{ station.crs === 'EPSG:4326' ? 'Местоположение по данным источника' : 'Для этого выпуска положение станции неизвестно.' }}</p>
        </div>
    </section>
</template>
