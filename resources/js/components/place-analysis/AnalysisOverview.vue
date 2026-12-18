<script setup lang="ts">
import { Layers, Satellite, Wind, RotateCw, ChevronRight } from '@lucide/vue'
import PoiCategoryChart from './PoiCategoryChart.vue'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate } from '@/utils/satellite'
import AirNearestReading from './AirNearestReading.vue'
import type { AnalysisBlock, AnalysisBlockKey, AnalysisStation, PoiCategory, SatelliteSelected } from '@/types/placeAnalysis'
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
    observation: SatelliteSelected | null
    radius: number
}>()
const emit = defineEmits<{ open: [AnalysisBlockKey]; load: [AnalysisBlockKey]; 'vegetation-settings': [] }>()

const cardNames = { poi: 'Объекты рядом', satellite: 'Растительность', air: 'Воздух' }
const cardIcons = { poi: Layers, satellite: Satellite, air: Wind }
const actionNames = { poi: 'объекты', satellite: 'растительность', air: 'воздух' }

function cardAction(card: Card) {
    return card.retry ?? `${card.phase === 'idle' ? 'Загрузить' : 'Обновить'} ${actionNames[card.key]}`
}

</script>

<template>
    <article v-for="card in cards" :key="card.key" class="pa-card pa-card--analysis" :class="[`is-${card.partial ? 'partial' : card.phase}`, { 'is-navigable': navigable }]" :data-analysis-block="card.key" :aria-busy="card.phase === 'loading'">
        <div class="pa-card__head">
            <span class="pa-card__glyph" :class="{ 'pa-card__glyph--sat': card.key === 'satellite', 'pa-card__glyph--air': card.key === 'air' }"><component :is="cardIcons[card.key]" :size="20" aria-hidden="true" /></span>
            <div>
                <div class="pa-card__title">
                    <h2>{{ cardNames[card.key] }}</h2>
                    <button v-if="navigable" class="pa-card__open" type="button" :aria-label="`Открыть ${actionNames[card.key]}`" @click="emit('open', card.key)"><ChevronRight :size="18" aria-hidden="true" /></button>
                </div>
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
        <AirNearestReading v-else-if="card.key === 'air' && card.phase === 'ready' && nearestStation" :station="nearestStation" />
        <div v-else-if="card.key === 'satellite' && card.phase === 'ready' && observation?.status === 'READY'" class="pa-overview-reading">
            <div class="pa-overview-reading__line">
                <span>NDVI <strong>{{ formatMeanNdvi(observation.mean_ndvi) }}</strong></span>
                <time :datetime="observation.date ?? undefined">Sentinel-2 · {{ formatObservationDate(observation.date) }}</time>
            </div>
            <p>Радиус {{ radius }} м<template v-if="observation.coverage"> · Данные для {{ formatCircleFraction(observation.coverage.usable_fraction) }} круга</template></p>
            <p v-if="observation.warnings?.length">Есть ограничения съёмки. Подробности во вкладке NDVI.</p>
        </div>
        <p v-else-if="card.phase !== 'error' && !(card.phase === 'idle' && card.cancelled) && (card.key !== 'poi' || poi?.status !== 'READY' || card.partial)"
            class="pa-card__summary">{{ card.summary }}</p>
        <template v-if="navigable && card.key === 'poi' && poi?.status === 'READY'">
            <PoiCategoryChart v-if="enabledCategories.length" :poi="poi" :enabled-categories="enabledCategories" />
            <p v-else class="pa-card__summary">Категории выключены. Выберите нужные во вкладке «Что рядом».</p>
        </template>
    </article>
    <button v-if="navigable && !vegetationEnabled" class="pa-vegetation-link" type="button"
        @click="emit('vegetation-settings')">Показать растительность <ChevronRight :size="14" aria-hidden="true" /></button>
</template>
