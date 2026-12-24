<script setup lang="ts">
import { computed } from 'vue'
import { categoryIcons } from './categoryIcons'
import { categoryRingBackground } from '@/utils/categoryRing'
import { categoryMeta, poiCategoryCount, poiTotal, financeSummary } from '@/place-analysis'
import type { AnalysisBlock, PoiCategory } from '@/types/placeAnalysis'

const props = defineProps<{ poi: AnalysisBlock<'poi'>; enabledCategories: readonly PoiCategory[] }>()

function countLabel(category: PoiCategory): number | string {
    const state = props.poi.availability_by_category?.[category]?.status
    if (state === 'ERROR') return 'Ошибка'
    if (state === 'UNAVAILABLE') return 'Нет данных'
    const coverage = props.poi.coverage?.by_category?.[category]?.status
    if (coverage === 'OUTSIDE_SERVICE_AREA') return 'Вне покрытия'
    const count = poiCategoryCount(props.poi.data, category)
    if (count !== null) return count
    return coverage === 'PARTIAL' ? 'Частичное покрытие' : 'Неизвестно'
}
const poiOverview = computed(() => props.enabledCategories.map(key => ({ key, count: countLabel(key) })))
const knownPoiCounts = computed(() => poiOverview.value.flatMap(row =>
    typeof row.count === 'number' ? [{ key: row.key, count: row.count }] : []))
const knownPoiTotal = computed(() => props.poi.data ? poiTotal(props.poi.data, knownPoiCounts.value.map(row => row.key)) : null)
const finance = computed(() => props.enabledCategories.includes('finance') ? financeSummary(props.poi.data) : null)
const overlap = computed(() => knownPoiCounts.value.reduce((sum, row) => sum + row.count, 0) !== knownPoiTotal.value)
const poiRingBackground = computed(() => categoryRingBackground(knownPoiCounts.value.map(row => ({
    color: categoryMeta[row.key].color, count: row.count,
}))))
</script>

<template>
    <div :class="$slots.default ? 'pa-nearby-tools' : 'pa-poi-overview'"
        :role="$slots.default ? 'region' : undefined" :aria-label="$slots.default ? 'Распределение объектов по категориям' : undefined">
        <div class="pa-poi-ring" :style="{ background: poiRingBackground }" aria-hidden="true">
            <span>{{ knownPoiCounts.length ? knownPoiTotal : '—' }}</span>
        </div>
        <slot v-if="$slots.default" />
        <dl v-else class="pa-card__counts" aria-label="Объекты по выбранным категориям">
            <div v-for="row in poiOverview" :key="row.key"><dt><component :is="categoryIcons[row.key]" :class="`pa-summary-icon--${row.key}`" :size="16" aria-hidden="true" />{{ categoryMeta[row.key].label }}</dt>
                <dd :class="{ 'pa-count-value': typeof row.count === 'number' }">{{ row.count }}</dd></div>
        </dl>
    </div>
    <p v-if="finance" class="pa-note">{{ finance }}</p>
    <p v-if="overlap" class="pa-note">Секторы показывают назначения. В центре каждый объект учтён один раз.</p>
    <p v-if="knownPoiCounts.length && knownPoiCounts.length < poiOverview.length" class="pa-note">На диаграмме — категории с известным количеством.</p>
</template>
