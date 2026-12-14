<script setup lang="ts">
import { computed } from 'vue'
import { Layers, Satellite, Wind, RotateCw, ChevronRight } from '@lucide/vue'
import { categoryIcons } from './categoryIcons'
import AirNearestReading from './AirNearestReading.vue'
import { categoryMeta, poiCategoryCount } from '@/place-analysis'
import type { AnalysisBlock, AnalysisBlockKey, AnalysisStation, PoiCategory } from '@/types/placeAnalysis'
import type { AnalysisBlockState } from '@/composables/usePlaceAnalysis'

interface Card {
    key: AnalysisBlockKey
    phase: AnalysisBlockState['phase']
    status: string
    showStatus: boolean
    summary: string
    retry: string | null
    cancelled: boolean
    disabled: boolean
    recalculate: boolean
    partial: boolean
}

const props = defineProps<{
    cards: readonly Card[]
    navigable: boolean
    vegetationEnabled: boolean
    poi?: AnalysisBlock<'poi'>
    enabledCategories: readonly PoiCategory[]
    nearestStation?: AnalysisStation
}>()
const emit = defineEmits<{ open: [AnalysisBlockKey]; load: [AnalysisBlockKey]; 'vegetation-settings': [] }>()

const cardNames = { poi: 'Объекты рядом', satellite: 'Растительность', air: 'Воздух' }
const cardIcons = { poi: Layers, satellite: Satellite, air: Wind }
const actionNames = { poi: 'объекты', satellite: 'растительность', air: 'воздух' }

function cardAction(card: Card) {
    return card.retry ?? `${card.phase === 'idle' ? 'Загрузить' : 'Обновить'} ${actionNames[card.key]}`
}

function countLabel(category: PoiCategory): number | string {
    const state = props.poi?.availability_by_category?.[category]?.status
    if (state === 'ERROR') return 'Ошибка'
    if (state === 'UNAVAILABLE') return 'Нет данных'
    const coverage = props.poi?.coverage?.by_category?.[category]?.status
    if (coverage === 'OUTSIDE_SERVICE_AREA') return 'Вне покрытия'
    const count = poiCategoryCount(props.poi?.data, category)
    if (count !== null) return count
    return coverage === 'PARTIAL' ? 'Частичное покрытие' : 'Неизвестно'
}
const poiOverview = computed(() => props.enabledCategories.map(key => ({ key, count: countLabel(key) })))
const knownPoiCounts = computed(() => poiOverview.value.flatMap(row =>
    typeof row.count === 'number' ? [{ key: row.key, count: row.count }] : []))
const knownPoiTotal = computed(() => knownPoiCounts.value.reduce((sum, row) => sum + row.count, 0))
const poiRingBackground = computed(() => {
    if (!knownPoiTotal.value) return 'var(--pa-border)'
    let start = 0
    const segments = knownPoiCounts.value.filter(row => row.count > 0).map(row => {
        const from = 100 * start / knownPoiTotal.value
        start += row.count
        return `${categoryMeta[row.key].color} ${from}% ${100 * start / knownPoiTotal.value}%`
    })
    return `conic-gradient(${segments.join(', ')})`
})
</script>

<template>
    <article v-for="card in cards" :key="card.key" class="pa-card pa-card--analysis" :class="[`is-${card.partial ? 'partial' : card.phase}`, { 'is-navigable': navigable }]" :data-analysis-block="card.key" :aria-busy="card.phase === 'loading'">
        <div class="pa-card__head">
            <span class="pa-card__glyph" :class="{ 'pa-card__glyph--sat': card.key === 'satellite', 'pa-card__glyph--air': card.key === 'air' }"><component :is="cardIcons[card.key]" :size="20" aria-hidden="true" /></span>
            <div>
                <h2>{{ cardNames[card.key] }}</h2>
                <p role="status" class="pa-card__status" :class="{ 'pa-visually-hidden': !card.showStatus }">{{ card.status }}</p>
            </div>
            <button v-if="!card.recalculate" :id="`pa-load-${card.key}`" class="pa-card__refresh"
                :class="{ 'has-label': card.retry || card.cancelled }" type="button"
                :aria-label="cardAction(card)" :title="cardAction(card)"
                :disabled="card.disabled" @click="emit('load', card.key)">
                <template v-if="card.retry">Повторить</template>
                <template v-else-if="card.cancelled">{{ card.phase === 'idle' ? 'Загрузить' : 'Обновить' }}</template>
                <RotateCw v-else :size="16" aria-hidden="true" />
            </button>
        </div>
        <slot v-if="card.recalculate" name="recalculate" />
        <div v-else-if="card.phase === 'loading'" class="pa-analysis-skeleton" aria-hidden="true">
            <span></span><span></span>
        </div>
        <AirNearestReading v-else-if="card.key === 'air' && nearestStation" :station="nearestStation" />
        <p v-else-if="!(card.phase === 'idle' && card.cancelled) && (card.key !== 'poi' || poi?.status !== 'READY' || card.partial)"
            class="pa-card__summary">{{ card.summary }}</p>
        <template v-if="navigable && card.key === 'poi' && poi?.status === 'READY'">
            <div v-if="poiOverview.length" class="pa-poi-overview">
                <div class="pa-poi-ring" :style="{ background: poiRingBackground }" aria-hidden="true">
                    <span>{{ knownPoiCounts.length ? knownPoiTotal : '—' }}</span>
                </div>
                <dl class="pa-card__counts" aria-label="Объекты по выбранным категориям">
                    <div v-for="row in poiOverview" :key="row.key"><dt><component :is="categoryIcons[row.key]" :class="`pa-summary-icon--${row.key}`" :size="16" aria-hidden="true" />{{ categoryMeta[row.key].label }}</dt>
                        <dd :class="{ 'pa-count-value': typeof row.count === 'number' }">{{ row.count }}</dd></div>
                </dl>
            </div>
            <p v-else class="pa-card__summary">Категории выключены. Выберите нужные во вкладке «Что рядом».</p>
            <p v-if="knownPoiCounts.length && knownPoiCounts.length < poiOverview.length" class="pa-note">На диаграмме — категории с известным количеством.</p>
        </template>
        <button v-if="navigable" class="pa-card__open" type="button" :aria-label="`Открыть ${actionNames[card.key]}`" @click="emit('open', card.key)">Подробнее<ChevronRight :size="15" aria-hidden="true" /></button>
    </article>
    <button v-if="navigable && !vegetationEnabled" class="pa-vegetation-link" type="button"
        @click="emit('vegetation-settings')">Показать растительность <ChevronRight :size="14" aria-hidden="true" /></button>
</template>
