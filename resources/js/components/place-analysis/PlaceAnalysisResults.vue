<script setup lang="ts">
import { computed, ref } from 'vue'
import { TriangleAlert } from '@lucide/vue'
import type {
    AnalysisBlockKey, PoiCategory, SatelliteData, SatelliteReleaseRef, SatelliteSelected,
} from '@/types/placeAnalysis'
import type { AnalysisBlockState } from '@/composables/usePlaceAnalysis'
import SatelliteRecalculation from './SatelliteRecalculation.vue'
import SatelliteObservation from './SatelliteObservation.vue'
import { categoryMeta } from '@/place-analysis'
import {
    formatMeanNdvi, formatObservationDate,
    satelliteCatalogLabel, satelliteReasonLabel,
} from '@/utils/satellite'
import AnalysisOverview from './AnalysisOverview.vue'
import { nearestAirStation } from '@/utils/airObservation'

const props = defineProps<{
    appliedRadius: number
    canLoad: boolean
    canLoadSatellite: boolean
    satelliteStaleRadius: number | null
    satelliteNeedsRadius: boolean
    tab: 'overview' | 'objects' | 'satellite' | 'air'
    blocks: Record<AnalysisBlockKey, AnalysisBlockState>
    cancelledBlocks: readonly AnalysisBlockKey[]
    categories: { failed: readonly PoiCategory[]; enabled: readonly PoiCategory[] }
    satelliteCatalog: SatelliteData | null
}>()
const emit = defineEmits<{
    open: [key: AnalysisBlockKey]
    load: [key: AnalysisBlockKey]
}>()
const airHeading = ref<HTMLHeadingElement | null>(null)
const allStationsOpen = ref(false)
function setStationsExpanded(value: boolean) { allStationsOpen.value = value }
const failedCategoryLabels = computed(() => props.categories.failed.map(category => categoryMeta[category].label).join(', '))
const names = { poi: 'Объекты', satellite: 'Растительность', air: 'Воздух' }
const keys = computed<AnalysisBlockKey[]>(() => props.tab === 'overview' ? ['poi', 'air', 'satellite'] : props.tab === 'objects' && poi.value?.status !== 'READY' ? ['poi'] : [])
function status(key: AnalysisBlockKey): string {
    const s = props.blocks[key]
    if (key === 'satellite' && props.satelliteNeedsRadius && s.phase !== 'loading') return 'Нужен пересчёт'
    if (s.phase === 'stale') return 'Параметры изменились. Ожидаем пересчёта.'
    if (s.phase === 'idle') return props.cancelledBlocks.includes(key) ? 'Не загружено' : 'Данные можно загрузить.'
    if (s.phase === 'loading') return 'Загрузка…'
    if (s.phase === 'ready') {
        if (key !== 'satellite') return 'Готово'
        const selected = selectedSatellite.value
        if (!selected) return 'Получен несогласованный ответ'
        if (selected.status === 'READY') return selected.layers ? 'Наблюдение готово' : 'Изображения недоступны'
        if (selected.reason === 'DATE_NOT_SELECTED') return 'Дата не выбрана'
        return satelliteReasonLabel(selected.reason)
    }
    if (s.phase === 'unavailable') return 'Данные недоступны'
    if (key === 'satellite' && satelliteReadFailed.value) return 'Ошибка чтения спутниковых данных'
    if (s.error?.kind === 'timeout') return 'Время ожидания истекло'
    if (s.error?.kind === 'invalid_response') return 'Получен несогласованный ответ'
    if (s.error?.kind === 'network') return 'Сеть недоступна'
    if (s.error?.status === 429) return s.retryBlocked ? 'Лимит запросов. Подождите перед повтором.' : 'Лимит запросов. Можно повторить.'
    if (s.error?.code === 'ADDRESS_NOT_FOUND') return 'Адрес не найден в активном наборе'
    if (s.error?.code === 'ADDRESS_SOURCE_UNAVAILABLE') return 'Набор адресов недоступен'
    if (key === 'air') return 'Не удалось загрузить данные о воздухе'
    return 'Ошибка загрузки блока'
}
const poi = computed(() => props.blocks.poi.response?.blocks.poi)
const satellite = computed(() => props.blocks.satellite.response?.blocks.satellite)
const satelliteReadFailed = computed(() => satellite.value?.status === 'ERROR' && satellite.value.code === 'SATELLITE_READ_FAILED')
const satelliteData = computed<SatelliteData | null>(() => satellite.value?.status === 'READY' ? satellite.value.data : null)
const satelliteInfo = computed<SatelliteData | null>(() => satelliteData.value ?? props.satelliteCatalog)
const selectedSatellite = computed<SatelliteSelected | null>(() => satelliteData.value?.selected ?? null)
const oldSatelliteSummary = computed(() => {
    if (props.satelliteStaleRadius === null) return ''
    const selected = selectedSatellite.value
    const value = selected?.mean_ndvi != null ? `NDVI ${formatMeanNdvi(selected.mean_ndvi)}` : 'Данные'
    const source = selected?.date ? ` · Sentinel-2 · ${formatObservationDate(selected.date)}` : ''
    return `${value} для ${props.satelliteStaleRadius} м${source}`
})
const satelliteDates = computed<SatelliteReleaseRef[]>(() => satelliteInfo.value?.available_dates ?? [])
const selectedCoverage = computed(() => selectedSatellite.value?.coverage ?? null)
const satelliteImageUnavailable = computed(() => (selectedCoverage.value?.prepared_pixels ?? 0) > 0 && !selectedSatellite.value?.layers)
const satelliteLoadFailed = computed(() => ['error', 'unavailable'].includes(props.blocks.satellite.phase))
const air = computed(() => props.blocks.air.response?.blocks.air)
const stations = computed(() => air.value?.status === 'READY' ? air.value.data.stations.filter(item => item.group !== 'outside').sort((a, b) =>
    Number(b.selected) - Number(a.selected) || (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity)) : [])
const nearestStation = computed(() => nearestAirStation(stations.value))
function showCardStatus(key: AnalysisBlockKey) {
    if (props.blocks[key].phase === 'unavailable') return false
    if (props.blocks[key].phase !== 'ready') return true
    return key === 'satellite' && (props.satelliteNeedsRadius || selectedSatellite.value?.status !== 'READY' || satelliteImageUnavailable.value)
}
const retryLabels = { poi: 'Повторить загрузку объектов', satellite: 'Повторить загрузку растительности', air: 'Повторить загрузку воздуха' }
function hasFailure(key: AnalysisBlockKey) {
    const phase = props.blocks[key].phase
    return phase === 'error' || phase === 'unavailable'
        || key === 'poi' && phase === 'ready' && props.categories.failed.length > 0
}
function partial(key: AnalysisBlockKey): boolean {
    if (key === 'satellite') {
        if (props.blocks.satellite.phase !== 'ready') return false
        if (satelliteImageUnavailable.value) return true
        return selectedSatellite.value?.status === 'READY' && !!selectedCoverage.value && selectedCoverage.value.usable_fraction < 1
    }
    if (key !== 'poi' || poi.value?.status !== 'READY') return false
    return props.categories.enabled.some(c => {
        return (poi.value?.availability_by_category?.[c]?.status ?? 'READY') !== 'READY'
            || poi.value?.coverage?.by_category?.[c]?.status !== 'COVERED'
            || poi.value?.completeness?.by_category?.[c]?.status === 'PARTIAL'
    })
}
function summary(key: AnalysisBlockKey): string {
    const state = props.blocks[key]
    if (state.phase === 'idle') return props.canLoad ? 'Данные ещё не загружены.' : 'Выберите место для анализа.'
    if (state.phase === 'stale') return ''
    if (state.phase === 'loading') return 'Получаем данные…'
    if (state.phase === 'error') return ''
    if (state.phase === 'unavailable') return key === 'satellite' ? 'Спутниковые снимки пока недоступны.' : key === 'air' ? 'Данные о станциях и наблюдениях пока недоступны.' : 'Данные об объектах недоступны.'
    if (key === 'poi') return partial(key) ? 'Данные загружены частично' : 'Данные загружены'
    if (key === 'satellite' && satelliteData.value) {
        const selected = satelliteData.value.selected
        if (selected.reason === 'DATE_NOT_SELECTED') {
            const catalog = satelliteCatalogLabel(satelliteData.value)
            return satelliteDates.value.length
                ? `${catalog}. Выберите дату во вкладке «Спутник» — каталог ещё не является наблюдением.`
                : 'В каталоге нет пригодных дат для этого круга.'
        }
        if (selected.reason === 'DATE_NOT_IN_CATALOG') return `${formatObservationDate(selected.date)} отсутствует в каталоге для этого круга.`
        if (selected.status === 'READY') return ''
        return `${formatObservationDate(selected.date)}: ${satelliteReasonLabel(selected.reason)}.`
    }
    if (key === 'air' && air.value?.status === 'READY') {
        return stations.value.length ? 'Расстояния до станций неизвестны.' : 'Станций в заданном радиусе нет.'
    }
    return 'Данных нет.'
}

const cards = computed(() => keys.value.map(key => {
    const { phase } = props.blocks[key]
    return {
        key, phase, status: status(key), showStatus: showCardStatus(key), summary: summary(key),
        allowAction: props.blocks[key].retryable !== false,
        retry: hasFailure(key) ? retryLabels[key] : null,
        cancelled: props.cancelledBlocks.includes(key),
        disabled: !!props.blocks[key].retryBlocked || !props.canLoad || phase === 'stale' || phase === 'loading' || key === 'satellite' && !props.canLoadSatellite,
        recalculate: key === 'satellite' && props.satelliteNeedsRadius,
        partial: partial(key),
    }
}))

function reloadAirSummary() {
    airHeading.value?.focus()
    emit('load', 'air')
}
</script>

<template>
    <div v-if="tab === 'air'" class="pa-air-heading">
        <h2 ref="airHeading" class="pa-title" tabindex="-1">{{ names.air }}</h2>
        <button v-if="!hasFailure('air')" id="pa-load-air" class="pa-outline" type="button" :disabled="!canLoad || blocks.air.phase === 'stale' || blocks.air.phase === 'loading'"
            @click="reloadAirSummary">{{ cancelledBlocks.includes('air') && blocks.air.phase === 'idle' ? 'Загрузить воздух' : 'Обновить' }}</button>
    </div>
    <div v-else-if="tab === 'objects'" class="pa-air-heading">
        <h2 class="pa-title">{{ names.poi }}</h2>
        <button v-if="poi?.status === 'READY' && !hasFailure('poi')" id="pa-load-poi" class="pa-outline" type="button" aria-label="Обновить объекты"
            :disabled="!canLoad || blocks.poi.phase === 'loading'" @click="emit('load', 'poi')">Обновить</button>
    </div>
    <h2 v-else-if="tab === 'satellite'" class="pa-title">{{ names.satellite }}</h2>
    <SatelliteRecalculation v-if="tab === 'satellite' && satelliteNeedsRadius" :previous="oldSatelliteSummary" :radius="appliedRadius"
        :loading="blocks.satellite.phase === 'loading'" :failed="blocks.satellite.phase === 'error'"
        :disabled="!canLoad || !canLoadSatellite" @reload="emit('load', 'satellite')" />
    <div v-if="tab === 'satellite'" v-show="!satelliteNeedsRadius">
        <SatelliteObservation v-if="satelliteData" :selected="satelliteData.selected" :radius="appliedRadius">
            <slot name="satellite-legend" />
        </SatelliteObservation>
        <slot name="satellite-controls" :catalog="satelliteInfo" :failed="satelliteLoadFailed" :disabled="!canLoad || !canLoadSatellite" />
        <p v-if="blocks.satellite.phase === 'loading'" class="pa-note" role="status">Загрузка спутниковых данных…</p>
        <button v-if="cancelledBlocks.includes('satellite') && !satelliteLoadFailed && !satelliteImageUnavailable"
            class="pa-outline" type="button" :disabled="!canLoad || !canLoadSatellite" @click="emit('load', 'satellite')">
            {{ blocks.satellite.phase === 'idle' ? 'Загрузить растительность' : 'Обновить растительность' }}
        </button>
        <div v-if="satelliteLoadFailed || satelliteImageUnavailable" class="pa-alert pa-alert--retry pa-analysis-retry"
            :class="{ 'pa-alert--error': satelliteLoadFailed }">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div role="status">
                <strong>{{ satelliteImageUnavailable ? 'Изображения недоступны' : satelliteReadFailed ? 'Не удалось прочитать спутниковые данные' : blocks.satellite.phase === 'unavailable' ? 'Спутниковый источник недоступен' : status('satellite') }}</strong>
                <p v-if="satelliteImageUnavailable">Аналитика по кругу сохранена.</p>
            </div>
            <button v-if="satelliteLoadFailed && blocks.satellite.retryable === true" class="pa-outline" type="button" :disabled="!canLoad || !canLoadSatellite || blocks.satellite.retryBlocked"
                @click="emit('load', 'satellite')">{{ retryLabels.satellite }}</button>
        </div>
        <p v-if="satelliteInfo && !satelliteDates.length" class="pa-note">В каталоге нет пригодных для этого круга дат.</p>
    </div>
    <AnalysisOverview v-if="keys.length" :cards="cards" :navigable="tab === 'overview'"
        :poi="poi" :enabled-categories="categories.enabled"
        :nearest-station="nearestStation" :observation="selectedSatellite" :radius="appliedRadius" @open="emit('open', $event)" @load="emit('load', $event)">
        <template #recalculate>
            <SatelliteRecalculation compact :previous="oldSatelliteSummary" :radius="appliedRadius"
                :loading="blocks.satellite.phase === 'loading'" :failed="blocks.satellite.phase === 'error'"
                :disabled="!canLoad || !canLoadSatellite" @reload="emit('load', 'satellite')" />
        </template>
    </AnalysisOverview>
    <template v-if="tab === 'objects' && poi?.status === 'READY'">
        <div v-if="hasFailure('poi')" class="pa-alert pa-alert--error pa-alert--retry pa-analysis-retry">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div role="status">
                <strong v-if="blocks.poi.phase === 'ready'">Не загрузились категории: {{ failedCategoryLabels }}</strong>
                <template v-else>
                    <strong>{{ status('poi') }}</strong>
                    <p v-if="poi?.status === 'READY'">Показаны загруженные ранее объекты.</p>
                </template>
            </div>
            <button v-if="blocks.poi.retryable !== false" id="pa-load-poi" class="pa-outline" type="button" :disabled="!canLoad || blocks.poi.retryBlocked" @click="emit('load', 'poi')">{{ retryLabels.poi }}</button>
        </div>
        <p v-else-if="blocks.poi.phase === 'loading'" class="pa-note" role="status">Обновляем объекты…</p>
        <slot name="objects" :poi="poi" :refreshing="blocks.poi.phase !== 'ready'" />
    </template>
    <template v-if="tab === 'air'">
        <slot name="station-search" />
        <div v-if="hasFailure('air')" class="pa-alert pa-alert--error pa-alert--retry pa-analysis-retry">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div role="status">
                <strong class="pa-air-block-status">{{ blocks.air.phase === 'unavailable' ? summary('air') : status('air') }}</strong>
                <p v-if="air?.status === 'READY'">Показаны данные предыдущей загрузки. Они могли устареть.</p>
            </div>
            <button v-if="blocks.air.retryable !== false" id="pa-load-air" class="pa-outline" type="button" :disabled="!canLoad || blocks.air.retryBlocked" @click="reloadAirSummary">{{ retryLabels.air }}</button>
        </div>
        <p v-else-if="blocks.air.phase !== 'ready'" class="pa-note pa-air-block-status" role="status">{{ status('air') }}</p>
        <template v-if="stations.length">
            <slot name="air-history" :stations="stations" :nearest-station="nearestStation"
                :expanded="allStationsOpen" :set-expanded="setStationsExpanded" />
        </template>
        <p v-else-if="blocks.air.phase === 'ready'" class="pa-note" role="status">Станций в заданном радиусе нет. Увеличьте радиус поиска.</p>
    </template>
</template>
