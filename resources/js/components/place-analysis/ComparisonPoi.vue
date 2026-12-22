<script setup lang="ts">
import ComparisonDining from './ComparisonDining.vue'
import { computed } from 'vue'
import type { ComparisonSide } from '@/composables/usePlaceComparison'
import type { ComparisonResultColumn } from './comparisonColumn'
import { differentFoodSources, type PoiCategory } from '@/place-analysis'
import { categoryIcons } from './categoryIcons'
import { comparePoiCounts } from '@/utils/placeComparisonMetrics'

const props = defineProps<{
    columns: readonly ComparisonResultColumn[]
    equalRadius: boolean
    category: PoiCategory | null
}>()
const emit = defineEmits<{ retry: [ComparisonSide]; category: [PoiCategory] }>()
const poiColumns = computed(() => props.columns.flatMap((column, position) =>
    column.summary ? [{ ...column, position }] : []))
const countsBySide = computed(() => comparePoiCounts(props.columns.map(column => column.summary?.poi)))
const sharedCondition = computed(() => {
    const [a, b] = props.columns.map(column => column.summary?.poi.condition)
    return a && a === b ? a : null
})
const poiNotes = computed(() => {
    const [a, b] = props.columns.map(column => column.summary?.poi.version)
    return [
        !props.equalRadius && 'Радиусы различаются.',
        a && b && a !== b && 'Выпуски объектов различаются.',
    ].filter(Boolean).join(' ')
})
</script>

<template>
    <p v-if="poiNotes" class="pa-comparison__note">{{ poiNotes }}</p>
    <p v-if="sharedCondition" class="pa-comparison__note">Обе зоны · {{ sharedCondition }}</p>
    <div v-for="column in columns" :key="column.side" :data-side="column.side">
        <p v-if="column.summary?.poi.finance" class="pa-comparison__note">{{ column.letter }} · {{ column.summary.poi.finance }}</p>
        <p v-if="!sharedCondition && column.summary?.poi.condition" class="pa-comparison__note">{{ column.letter }} · {{ column.summary.poi.condition }}</p>
        <p v-if="column.summary?.poi.loading || column.retryable.includes('poi')" class="pa-comparison__status" role="status">
            {{ column.letter }} · {{ column.summary?.poi.text }}
            <button v-if="column.retryable.includes('poi')" class="pa-comparison__link" type="button"
                @click="emit('retry', column.side)">Повторить загрузку объектов</button>
        </p>
    </div>
    <p v-if="countsBySide.equal.length" class="pa-comparison__equal">
        Одинаково<span v-for="row in countsBySide.equal" :key="row.key"> · {{ row.label.toLowerCase() }} {{ row.counts[0] }}</span>
    </p>
    <div v-if="columns.length === 2 && countsBySide.different.length" class="pa-comparison__poi-row pa-comparison__poi-heading">
        <div class="pa-comparison__bars">
            <span v-for="column in poiColumns" :key="column.side" :class="{ 'is-b': column.index === 1 }">Место {{ column.letter }}</span>
        </div>
    </div>
    <ul class="pa-comparison__poi-list">
        <li v-for="row in countsBySide.different" :key="row.key" class="pa-comparison__poi-row" :data-category="row.key">
            <button class="pa-comparison__category" type="button" :aria-pressed="category === row.key"
                @click="emit('category', row.key)">
                <component :is="categoryIcons[row.key]" :size="16" aria-hidden="true" />{{ row.label }}
            </button>
            <div v-if="row.key !== 'food' || !differentFoodSources(columns[0]?.summary?.poi, columns[1]?.summary?.poi)" class="pa-comparison__bars">
                <div v-for="column in poiColumns" :key="column.side" :data-side="column.side" role="group"
                    class="pa-comparison__count" :class="{ 'is-b': column.index === 1 }" :aria-label="`Место ${column.letter}`">
                    <span v-if="columns.length === 2 && equalRadius && row.counts[column.position] != null" class="pa-comparison__track" aria-hidden="true">
                        <span :style="{ width: `${row.counts[column.position]! / countsBySide.maximum * 100}%` }"></span>
                    </span>
                    <strong v-if="row.counts[column.position] != null">{{ row.counts[column.position] }}</strong>
                    <span v-else class="pa-comparison__count-status">
                        <span aria-hidden="true">—</span>
                        <span v-if="!column.summary?.poi.reasons[row.key]" class="pa-visually-hidden">{{ column.summary?.poi.text || 'Нет данных' }}</span>
                    </span>
                    <small v-if="column.summary?.poi.reasons[row.key]" style="grid-column: 1 / -1; overflow-wrap: anywhere">
                        {{ column.summary.poi.reasons[row.key] }}
                    </small>
                </div>
            </div>
            <ComparisonDining v-if="row.key === 'food'" :columns="columns" :equal-radius="equalRadius" />
        </li>
    </ul>
</template>
