<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { AirSnapshotState } from '@/composables/useAirSnapshotRequest'
import type { AirDailyHistory } from '@/types/placeAnalysis'
import { observationDate } from '@/utils/observationDate'
import { airDateLabel } from '@/utils/airObservation'

const props = defineProps<{ state: AirSnapshotState<AirDailyHistory> }>()
const emit = defineEmits<{ retry: [] }>()
const metric = ref<'pm2_5' | 'pm10'>('pm2_5')
const days = computed(() => props.state.phase === 'ready' ? props.state.data.days : [])
const hasPm10 = computed(() => days.value.some(day => day.pm10.hours > 0))
const readings = computed(() => days.value.map(day => day[hasPm10.value ? metric.value : 'pm2_5']))
const index = ref(29)
const preview = ref<number | null>(null)
const displayed = computed(() => preview.value ?? index.value)
watch(days, () => {
    preview.value = null
    index.value = Math.max(0, days.value.length - 1)
    metric.value = 'pm2_5'
})
const selected = computed(() => readings.value[displayed.value])
const selectedDay = computed(() => days.value[displayed.value]?.day)
const values = computed(() => readings.value.flatMap(reading => reading.value === null ? [] : [reading.value]))
const number = new Intl.NumberFormat('ru-RU', { maximumSignificantDigits: 3 })
const plot = computed(() => {
    const min = Math.min(0, ...values.value)
    const max = Math.max(0, ...values.value)
    const scale = Math.max(1, -min, max)
    const position = (value: number) => 100 * (value / scale - min / scale) / (max / scale - min / scale || 1)
    const baseline = position(0)
    return {
        min, max, baseline,
        bars: readings.value.map(({ value }) => {
            if (value === null) return null
            const y = position(value)
            return { bottom: `min(${Math.min(y, baseline)}%, calc(100% - 2px))`, height: value === 0 ? '2px' : `${Math.abs(y - baseline)}%` }
        }),
    }
})

function dayAt(event: MouseEvent) {
    const { left, width } = (event.currentTarget as HTMLElement).getBoundingClientRect()
    return Math.min(days.value.length - 1, Math.max(0, Math.floor((event.clientX - left) * days.value.length / width)))
}
</script>

<template>
    <div v-if="state.phase !== 'ready'">
        <p class="pa-note" role="status">
            <template v-if="state.phase === 'snapshot-changed'">Выпуск изменился. Нажмите «Обновить» рядом со списком станций.</template>
            <template v-else-if="state.phase === 'error'">Не удалось открыть историю за 30 дней.</template>
            <template v-else>Загрузка истории за 30 дней…</template>
        </p>
        <button v-if="state.phase === 'error'" type="button" class="pa-outline" @click="emit('retry')">Повторить загрузку за 30 дней</button>
    </div>
    <section v-else class="pa-daily-air" aria-label="Средние концентрации за сутки">
        <div class="pa-daily-air__header">
            <strong>{{ metric === 'pm10' ? 'Частицы PM10' : 'Мелкие частицы PM2,5' }} · мкг/м³</strong>
            <select v-if="hasPm10" v-model="metric" class="pa-outline" aria-label="Показатель за 30 дней">
                <option value="pm2_5">PM2,5</option>
                <option value="pm10">PM10</option>
            </select>
        </div>
        <p class="pa-note">{{ airDateLabel(days[0]!.day) }} — {{ airDateLabel(days.at(-1)!.day) }} · среднее за сутки</p>
        <div class="pa-daily-air__chart" aria-hidden="true" :class="{ 'is-pm10': metric === 'pm10' }">
            <div class="pa-daily-air__scale"><span>{{ number.format(plot.max) }}</span><span v-if="plot.max !== plot.min">{{ number.format(plot.min) }}</span></div>
            <div class="pa-daily-air__plot" @pointermove="event => { if (event.pointerType !== 'touch') preview = dayAt(event) }"
                @pointerleave="preview = null" @pointercancel="preview = null" @click="index = dayAt($event); preview = null">
                <div class="pa-daily-air__baseline" :style="{ bottom: `${plot.baseline}%` }"></div>
                <div class="pa-daily-air__column" v-for="(day, i) in days" :key="day.day" :class="{ 'is-current': i === displayed }">
                    <span v-if="plot.bars[i]" class="pa-daily-air__bar" :style="plot.bars[i]"></span>
                    <span v-else class="pa-daily-air__gap"></span>
                </div>
            </div>
            <div class="pa-daily-air__dates">
                <span>{{ airDateLabel(days[0]!.day, false) }}</span>
                <span>{{ airDateLabel(days[14]!.day, false) }}</span>
                <span>{{ airDateLabel(days.at(-1)!.day, false) }}</span>
            </div>
        </div>
        <p v-if="selected && selectedDay" class="pa-daily-air__detail" role="status">
            {{ observationDate(selectedDay) }} ·
            <strong>{{ selected.value !== null ? `${number.format(selected.value)} мкг/м³` : selected.hours ? 'Недостаточно данных' : 'Нет данных' }}</strong>
            <span v-if="selected.hours < 24"> · {{ selected.hours }} из 24 ч</span>
        </p>
        <label class="pa-daily-air__slider">Посмотреть день
            <input v-model.number="index" @focus="preview = null" @keydown="preview = null" type="range" min="0" :max="days.length - 1"
                :aria-valuetext="days[index] ? observationDate(days[index].day) : undefined">
        </label>
        <p class="pa-note"><template v-if="values.length < days.length">Дней без среднего — {{ days.length - values.length }}. </template>Для среднего нужно не менее {{ state.data.minimum_hours }} ч с данными.</p>
    </section>
</template>

<style scoped>
.pa-daily-air { display: grid; gap: 8px; }
.pa-daily-air p { margin: 0; }
.pa-daily-air__header { display: flex; align-items: center; flex-wrap: wrap; justify-content: space-between; gap: 6px; }
.pa-daily-air__header select { margin: 0; }
.pa-daily-air__chart { display: grid; grid-template-columns: max-content minmax(0, 1fr); grid-template-rows: minmax(96px, 1fr) auto; gap: 4px 6px; }
.pa-daily-air__scale { display: flex; flex-direction: column; justify-content: space-between; color: var(--pa-muted); font-size: var(--pa-text-caption); }
.pa-daily-air__dates { grid-column: 2; display: flex; justify-content: space-between; color: var(--pa-muted); font-size: var(--pa-text-caption); }
.pa-daily-air__plot { display: grid; grid-template-columns: repeat(30, minmax(0, 1fr)); position: relative; border-top: 1px solid var(--pa-border); }
.pa-daily-air__baseline { position: absolute; width: 100%; border-top: 1px solid var(--pa-border); }
.pa-daily-air__column { position: relative; }
.pa-daily-air__column.is-current { background: var(--pa-accent-soft); box-shadow: inset 0 -2px var(--pa-accent); }
.pa-daily-air__bar, .pa-daily-air__gap { position: absolute; inset-inline: 14%; }
.pa-daily-air__bar { background: var(--pa-accent); }
.pa-daily-air__chart.is-pm10 .pa-daily-air__bar { background: light-dark(#4b62a6, #a8b9ff); }
.pa-daily-air__gap { bottom: 3px; height: 5px; background: var(--pa-soft); opacity: .65; }
.pa-daily-air__detail { padding: 6px 8px; background: var(--pa-accent-soft); border-radius: 6px; }
.pa-daily-air__slider { display: grid; color: var(--pa-muted); }
.pa-daily-air__slider input { width: 100%; min-height: 36px; accent-color: var(--pa-accent); }
@media (pointer: coarse) {
    .pa-daily-air__slider input { min-height: 44px; }
}
.pa-air-dock .pa-daily-air { grid-template-rows: auto auto minmax(0, 1fr) auto auto auto; gap: 2px; }
.pa-air-dock .pa-daily-air__chart { grid-template-rows: minmax(0, 1fr) auto; }
.pa-air-dock .pa-daily-air__slider { display: flex; align-items: center; gap: 8px; white-space: nowrap; }
</style>
