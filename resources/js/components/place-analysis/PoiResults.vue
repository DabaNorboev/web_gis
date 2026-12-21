<script setup lang="ts">
import { computed, toRef } from 'vue'
import { Layers } from '@lucide/vue'
import type { AnalysisBlock, PoiCategory } from '@/types/placeAnalysis'
import { categoryIcons } from '@/components/place-analysis/categoryIcons'
import PoiResultList, { type PoiListState } from './PoiResultList.vue'
import PoiSources from './PoiSources.vue'
import PoiCategoryChart from './PoiCategoryChart.vue'
import { categoryMeta, poiCategoryCount, poiTotal } from '@/place-analysis'

const props = defineProps<{
    poi: Extract<AnalysisBlock<'poi'>, { status: 'READY' }>
    refreshing: boolean
    poiList: PoiListState
    category: PoiCategory | 'all'
    enabledCategories: readonly PoiCategory[]
}>()
const emit = defineEmits<{
    category: [key: PoiCategory | 'all']
    poi: [id: string]
    'highlight-poi': [id: string | null, origin: 'pointer' | 'focus']
}>()
const poi = toRef(props, 'poi')
const visibleCategories = computed(() => props.category === 'all'
    ? props.enabledCategories
    : props.enabledCategories.filter(category => category === props.category))
const stopSummary = computed(() => poi.value.data.official_stop_summary)
const unlocatedStops = computed(() => Math.max(0, (stopSummary.value?.source_without_coordinates ?? 0) - (stopSummary.value?.excluded_outside_scope ?? 0)))
const unlocatedWord = computed(() => { const plural = new Intl.PluralRules('ru').select(unlocatedStops.value); return plural === 'one' ? 'запись' : plural === 'few' ? 'записи' : 'записей' })
const emptyPoiSummary = computed(() => {
    const selected = visibleCategories.value
    const block = poi.value
    if (props.refreshing || props.poiList.items.length || !selected.length) return null
    const availability = selected.map(c => block.availability_by_category?.[c]?.status)
    if (availability.every(status => status === 'ERROR' || status === 'UNAVAILABLE')) return null
    const coverage = selected.map(c => block.coverage?.by_category?.[c]?.status)
    if (coverage.every(status => status === 'OUTSIDE_SERVICE_AREA')) return 'Круг вне покрытия выбранных категорий.'
    const counts = selected.map(c => poiCategoryCount(block.data, c))
    if (counts.some(count => count != null && count > 0)) return null
    const incomplete = availability.some(status => status === 'ERROR' || status === 'UNAVAILABLE')
        || selected.some(c => block.completeness?.by_category?.[c]?.status === 'PARTIAL')
    return counts.some(count => count == null) || coverage.some(status => status !== 'COVERED') || incomplete
        ? 'В доступных данных объекты не найдены. Покрытие или полнота данных ограничены.'
        : 'В используемых источниках объекты в круге не найдены.'
})
const foundSummary = computed(() => {
    const data = poi.value.data
    const selected = visibleCategories.value
    if (!selected.length) return 'Все категории скрыты. Включите нужные в настройках категорий.'
    if (selected.some(c => poi.value.availability_by_category?.[c]?.status === 'ERROR') && selected.length === 1) return 'Не удалось загрузить объекты.'
    if (selected.some(c => poi.value.availability_by_category?.[c]?.status === 'UNAVAILABLE') && selected.length === 1) return 'Данные этой категории пока недоступны.'
    const count = poiTotal(data, selected)
    const label = props.category === 'all' ? 'Все категории' : categoryMeta[props.category].label
    if (emptyPoiSummary.value) return emptyPoiSummary.value
    if (count === null) return `${label} · показано ${props.poiList.items.length} в круге. Данные загружены частично.`
    const listed = props.poiList.items.length === count ? '' : ` · в списке ${props.poiList.items.length}`
    return `${label} · ${count} в круге${listed}`
})
</script>

<template>
    <p class="pa-found-summary" :class="{ 'pa-stop-found': category === 'official_stop' && stopSummary?.found_count != null && !['ERROR', 'UNAVAILABLE'].includes(poi.availability_by_category?.official_stop?.status ?? '') }" role="status">{{ foundSummary }}</p>
    <div class="pa-chips" role="group" aria-label="Категории объектов">
        <button class="pa-chip" :class="{ 'is-active': category === 'all' }" :aria-pressed="category === 'all'" type="button" @click="emit('category', 'all')"><Layers :size="14" aria-hidden="true" />Все</button>
        <button v-for="key in enabledCategories" :key="key" class="pa-chip" :class="{ 'is-active': category === key }" :aria-pressed="category === key" type="button" @click="emit('category', key)"><component :is="categoryIcons[key]" :size="14" aria-hidden="true" />{{ categoryMeta[key].label }} ({{ poiCategoryCount(poi.data, key) ?? '—' }})</button>
    </div>
    <template v-for="categoryKey in visibleCategories" :key="categoryKey">
        <p v-if="poi.availability_by_category?.[categoryKey]?.status !== undefined && poi.availability_by_category[categoryKey].status !== 'READY'" class="pa-note" role="status">{{ categoryMeta[categoryKey].label }}: {{ poi.availability_by_category[categoryKey].status === 'ERROR' ? 'Ошибка категории' : 'Категория недоступна' }}: {{ poi.availability_by_category[categoryKey].message }}</p>
        <p v-if="categoryKey === 'official_stop' && unlocatedStops" class="pa-note pa-stop-unlocated">В исходном наборе {{ unlocatedStops }} {{ unlocatedWord }} без координат. Неизвестно, относятся ли они к этой окрестности</p>
    </template>
    <section v-if="enabledCategories.length" class="pa-poi-chart-panel" aria-label="Распределение объектов по категориям">
        <h3>Объекты по категориям</h3>
        <PoiCategoryChart :poi="poi" :enabled-categories="enabledCategories" />
    </section>
    <PoiResultList v-bind="poiList" :empty="!!emptyPoiSummary" :all-categories="category === 'all'"
        @poi="emit('poi', $event)" @highlight-poi="(id, origin) => emit('highlight-poi', id, origin)" />
    <PoiSources :items="poiList.observations" />
</template>
