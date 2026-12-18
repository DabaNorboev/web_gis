<script setup lang="ts">
import { computed, useId } from 'vue'
import { compareVegetation } from '@/utils/placeComparisonMetrics'
import { formatMeanNdvi, formatObservationDate } from '@/utils/satellite'
import type { PlaceComparisonSummary } from '@/utils/placeComparisonSummary'
import type { ComparisonColumn } from './comparisonColumn'
import type { ComparisonSide } from '@/composables/usePlaceComparison'

type VegetationColumn = Pick<ComparisonColumn, 'side' | 'index' | 'letter' | 'summary' | 'catalog' | 'retryable' | 'radius'>

const props = defineProps<{
    columns: readonly VegetationColumn[]
    first: PlaceComparisonSummary
    second: PlaceComparisonSummary | null
    equalRadius: boolean
    date: string | null
    canChooseDate: boolean
}>()
const emit = defineEmits<{ date: [string]; retry: [ComparisonSide] }>()
const dateStatusId = useId()
const noUsableReasons = ['NO_PREPARED_DATA', 'NO_GEOGRAPHIC_DATA', 'NO_USABLE_NDVI']
const dateColumns = computed(() => props.columns.map(column => {
    const { catalog } = column
    return {
        ...column, catalog,
        available: new Set(catalog?.available_dates.map(item => item.date)),
        releases: new Map(catalog?.releases.map(item => [item.date, item])),
    }
}))
const snapshotDates = computed(() => {
    const dates = new Set(dateColumns.value.flatMap(column =>
        [...column.available, ...(props.second ? column.releases.keys() : [])]))
    if (props.date) dates.add(props.date)
    return [...dates].sort().map(date => ({
        date,
        available: dateColumns.value.every(column => column.available.has(date)),
        statuses: dateColumns.value.map(column => {
            const release = column.releases.get(date)
            const status = column.available.has(date) ? 'Пригодно'
                : !column.catalog ? 'Статус неизвестен'
                : !release ? 'Нет снимка'
                : noUsableReasons.includes(release.reason ?? '') ? 'Нет пригодных данных' : 'Недоступно'
            return { side: column.side, text: `${column.letter} · ${status}` }
        }),
    }))
})
const hasCommonDate = computed(() => snapshotDates.value.some(item => item.available))
const hasAlternativeDate = computed(() => props.canChooseDate
    && snapshotDates.value.some(item => item.available && item.date !== props.date))
function focusAlternativeDate(event: MouseEvent) {
    if (!(event.currentTarget instanceof HTMLButtonElement)) return
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>('button[data-alternative-date]:enabled')?.focus()
}
const vegetationMetrics = computed(() => compareVegetation(props.first.satellite, props.second?.satellite, props.equalRadius))
const comparisonLimits = computed(() => {
    const a = props.first.satellite
    const b = props.second?.satellite
    if (!b || !vegetationMetrics.value.hasValues || vegetationMetrics.value.comparable) return ''
    const reasons = []
    if (!props.equalRadius) reasons.push('разные радиусы')
    if (!a.date || !b.date) reasons.push('дата не подтверждена')
    else if (a.date !== b.date) reasons.push('разные даты')
    if (!a.version || !b.version) reasons.push('выпуск не подтверждён')
    else if (a.date === b.date && a.version !== b.version) reasons.push('разные выпуски данных')
    return reasons.join(', ')
})
const ndviDifference = computed(() => {
    const difference = vegetationMetrics.value.difference
    if (!difference) return null
    return { higher: props.columns.find(column => column.side === difference.higher)!.letter, amount: difference.amount }
})
const ndviRows = computed(() => props.columns.flatMap(column => {
    const satellite = column.summary?.satellite
    if (!satellite || !props.date && satellite.dateMissing) return []
    const retry = column.retryable.includes('satellite')
    const selected = column.catalog?.selected
    const noUsableData = !!props.second && !!props.date && selected?.date === props.date
        && !!satellite.date && noUsableReasons.includes(selected.reason ?? '')
    const coverage = noUsableData || vegetationMetrics.value.coverage ? null : satellite.coverage
    const text = noUsableData ? `Для ${column.letter} на эту дату нет пригодных данных` : satellite.text
    return vegetationMetrics.value.sameText && !coverage && !retry ? [] : [{ ...column, satellite, coverage, retry, text, noUsableData }]
}))
</script>

<template>
    <div class="pa-comparison__snapshot">
        <strong>{{ second ? 'Общая дата снимка' : 'Дата снимка' }}</strong>
        <div v-if="snapshotDates.length" class="pa-comparison__dates" role="group"
            :aria-label="columns.length > 1 ? 'Общая дата снимка' : 'Дата снимка места А'">
            <button v-for="item in snapshotDates" :key="item.date" type="button"
                :aria-pressed="item.date === date" :aria-label="formatObservationDate(item.date)"
                :aria-describedby="second ? `${dateStatusId}-${item.date}` : undefined"
                :data-alternative-date="item.date !== date ? '' : undefined"
                :disabled="!canChooseDate || !item.available" @click="emit('date', item.date)">
                <span>{{ formatObservationDate(item.date) }}</span>
                <span v-if="second" :id="`${dateStatusId}-${item.date}`" :class="item.available ? 'pa-visually-hidden' : 'pa-comparison__date-status'">
                    <template v-if="item.available">{{ item.statuses.map(status => status.text).join(' ') }}</template>
                    <template v-else>
                        <span v-for="status in item.statuses" :key="status.side">{{ status.text }}</span>
                    </template>
                </span>
            </button>
        </div>
        <p v-if="hasCommonDate && !date" class="pa-comparison__note">Выберите дату для расчёта NDVI.</p>
        <p v-if="!hasCommonDate && columns.every(column => column.catalog)" class="pa-comparison__note">
            {{ second ? 'Нет общей даты с пригодными данными' : 'Доступных дат снимков нет' }}
        </p>
    </div>
    <p v-if="ndviDifference" class="pa-comparison__equal">Средний NDVI для {{ ndviDifference.higher }} выше на <strong class="pa-comparison__measure">{{ formatMeanNdvi(ndviDifference.amount) }}</strong></p>
    <p v-else-if="vegetationMetrics.similar" class="pa-comparison__equal">Без различий по NDVI<span v-if="vegetationMetrics.sameText"> · <strong class="pa-comparison__measure">{{ first.satellite.text }}</strong></span></p>
    <p v-else-if="comparisonLimits" class="pa-comparison__note">Разница NDVI недоступна — {{ comparisonLimits }}.</p>
    <p v-else-if="columns.some(column => column.summary?.satellite.value != null)" class="pa-comparison__note">Средний NDVI в круге</p>
    <p v-if="vegetationMetrics.coverage" class="pa-comparison__note">Обе зоны · {{ vegetationMetrics.coverage }}</p>
    <div v-for="column in ndviRows" :key="column.side" :data-side="column.side" class="pa-comparison__ndvi">
        <div class="pa-comparison__detail-row">
            <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }">{{ column.letter }}</span>
            <strong v-if="!vegetationMetrics.sameText" :class="{ 'pa-comparison__measure': column.satellite.value !== null }">{{ column.text }}</strong>
            <span v-if="!equalRadius && column.radius != null" class="pa-comparison__note">Радиус {{ column.radius }} м</span>
            <span v-if="column.satellite.date && second && first.satellite.date !== second.satellite.date" class="pa-comparison__note">{{ column.satellite.date }}</span>
            <span v-if="column.coverage" class="pa-comparison__note">{{ column.coverage }}</span>
            <button v-if="column.retry" class="pa-comparison__link" type="button" @click="emit('retry', column.side)">Повторить загрузку NDVI</button>
        </div>
    </div>
    <button v-if="hasAlternativeDate && ndviRows.some(column => column.noUsableData)"
        class="pa-comparison__link" type="button"
        @click="focusAlternativeDate">Выбрать другую общую дату</button>
</template>
