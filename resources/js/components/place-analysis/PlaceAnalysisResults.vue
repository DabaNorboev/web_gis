<script setup lang="ts">
import type { CurrentWeather } from '@/api/weather'
import PoiCategorySettings from './PoiCategorySettings.vue'
import PlaceAnalysisGuide from './PlaceAnalysisGuide.vue'
import { computed, ref } from 'vue'
import { RotateCw, TriangleAlert } from '@lucide/vue'
import type {
    AnalysisBlockKey, PoiCategory, SatelliteData, SatelliteReleaseRef, SatelliteSelected,
} from '@/types/placeAnalysis'
import type { AnalysisBlockState } from '@/composables/usePlaceAnalysis'
import SatelliteRecalculation from './SatelliteRecalculation.vue'
import PoiResultList, { type PoiListState } from './PoiResultList.vue'
import PoiCategoryChart from './PoiCategoryChart.vue'
import { categoryMeta, foodSource, poiCategoryCount, poiTotal, type PoiPreset } from '@/place-analysis'
import {
    formatMeanNdvi, formatObservationDate,
    satelliteCatalogLabel, satelliteReasonLabel,
} from '@/utils/satellite'
import AnalysisOverview from './AnalysisOverview.vue'
import { nearestAirStation } from '@/utils/airObservation'

const plurals = new Intl.PluralRules('ru')
const props = defineProps<{
    wind?: CurrentWeather
    appliedRadius: number
    canLoad: boolean
    canLoadSatellite: boolean
    satelliteStaleRadius: number | null
    satelliteNeedsRadius: boolean
    tab: 'overview' | 'objects' | 'satellite' | 'air'
    blocks: Record<AnalysisBlockKey, AnalysisBlockState>
    cancelledBlocks: readonly AnalysisBlockKey[]
    failedCategories: readonly PoiCategory[]
    poi: import('@/types/placeAnalysis').AnalysisBlock<'poi'> | undefined
    poiList: PoiListState
    category: PoiCategory | 'all'
    enabledCategories: readonly PoiCategory[]
    availableCategories: readonly PoiCategory[]
    satelliteCatalog: SatelliteData | null
}>()
const emit = defineEmits<{
    open: [key: AnalysisBlockKey]; load: [key: AnalysisBlockKey]; category: [key: PoiCategory | 'all']; 'toggle-category': [key: PoiCategory]; preset: [PoiPreset]; poi: [id: string]
    'highlight-poi': [id: string | null, origin: 'pointer' | 'focus']
}>()
const airHeading = ref<HTMLHeadingElement | null>(null)
const categorySettingsOpen = ref(false)
const allStationsOpen = ref(false)
function setStationsExpanded(value: boolean) { allStationsOpen.value = value }
const diningError = computed(() => poi.value?.dining?.status === 'ERROR')
const failedCategoryLabels = computed(() => [
    ...props.failedCategories.map(category => categoryMeta[category].label),
    ...(diningError.value ? ['Общепит и цены'] : []),
].join(', '))
const names = { poi: 'Что рядом', satellite: 'Растительность', air: 'Воздух' }
const keys = computed<AnalysisBlockKey[]>(() => props.tab === 'overview' ? ['poi', 'air', 'satellite'] : props.tab === 'objects' && poi.value?.status !== 'READY' ? ['poi'] : [])
function status(key: AnalysisBlockKey): string {
    if (key === 'poi' && poi.value?.dining?.data && (s.phase === 'error' || s.phase === 'unavailable')) return 'Часть объектов недоступна'
    const s = props.blocks[key]
    if (key === 'satellite' && props.satelliteNeedsRadius && s.phase !== 'loading') return 'Нужен пересчёт'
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
    if (s.error?.status === 429) return 'Лимит запросов; повторите позже'
    if (s.error?.code === 'ADDRESS_NOT_FOUND') return 'Адрес не найден в активном наборе'
    if (s.error?.code === 'ADDRESS_SOURCE_UNAVAILABLE') return 'Набор адресов недоступен'
    if (key === 'air') return 'Не удалось загрузить данные о воздухе'
    return 'Ошибка загрузки блока'
}
const poi = computed(() => props.poi)
const visibleCategories = computed(() => props.category === 'all'
    ? props.enabledCategories
    : props.enabledCategories.filter(category => category === props.category))
const stopSummary = computed(() => poi.value?.status === 'READY' ? poi.value.data.official_stop_summary : undefined)
const unlocatedStops = computed(() => Math.max(0, (stopSummary.value?.source_without_coordinates ?? 0) - (stopSummary.value?.excluded_outside_scope ?? 0)))
const unlocatedWord = computed(() => { const plural = new Intl.PluralRules('ru').select(unlocatedStops.value); return plural === 'one' ? 'запись' : plural === 'few' ? 'записи' : 'записей' })
const emptyPoiSummary = computed(() => {
    const selected = visibleCategories.value
    const block = poi.value
    if (block?.status !== 'READY' || props.poiList.items.length || !selected.length) return null
    if (props.category === 'food' && block.dining?.data?.places.length) return 'Нет заведений по выбранным фильтрам.'
    if (props.blocks.poi.phase !== 'ready' && props.category !== 'food') return null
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
    if (poi.value?.status !== 'READY') return ''
    const data = poi.value.data
    const selected = visibleCategories.value
    if (!selected.length) return 'Все категории скрыты. Откройте настройки фильтра.'
    if (selected.some(c => poi.value?.availability_by_category?.[c]?.status === 'ERROR') && selected.length === 1) return 'Не удалось загрузить объекты.'
    if (selected.some(c => poi.value?.availability_by_category?.[c]?.status === 'UNAVAILABLE') && selected.length === 1) return 'Данные этой категории пока недоступны.'
    const count = poiTotal(data, selected)
    const label = props.category === 'all' ? 'Все категории' : categoryMeta[props.category].label
    if (emptyPoiSummary.value) return emptyPoiSummary.value
    if (count === null) return `${label} · показано ${props.poiList.items.length} в круге. Данные загружены частично.`
    const listed = props.poiList.items.length === count ? '' : ` · в списке ${props.poiList.items.length}`
    const form = plurals.select(count)
    const word = form === 'one' ? 'объект' : form === 'few' ? 'объекта' : 'объектов'
    return `${count} ${word} в радиусе ${props.appliedRadius} м${listed}`
})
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
const stations = computed(() => air.value?.status === 'READY' ? [...air.value.data.stations].sort((a, b) =>
    (a.distance_m ?? Infinity) - (b.distance_m ?? Infinity)) : [])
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
        || key === 'poi' && phase === 'ready' && (props.failedCategories.length > 0 || diningError.value)
}
function partial(key: AnalysisBlockKey): boolean {
    if (key === 'satellite') {
        if (props.blocks.satellite.phase !== 'ready') return false
        if (satelliteImageUnavailable.value) return true
        return selectedSatellite.value?.status === 'READY' && !!selectedCoverage.value && selectedCoverage.value.usable_fraction < 1
    }
    if (key !== 'poi' || poi.value?.status !== 'READY') return false
    return props.enabledCategories.some(c => {
        return (poi.value?.availability_by_category?.[c]?.status ?? 'READY') !== 'READY'
            || poi.value?.coverage?.by_category?.[c]?.status !== 'COVERED'
            || poi.value?.completeness?.by_category?.[c]?.status === 'PARTIAL'
    })
}
function summary(key: AnalysisBlockKey): string {
    const state = props.blocks[key]
    if (key === 'poi' && poi.value?.dining?.data && state.phase !== 'ready') return 'Общепит доступен. Часть объектов не загрузилась.'
    if (state.phase === 'idle') return props.canLoad ? 'Данные ещё не загружены.' : 'Выберите место для анализа.'
    if (state.phase === 'loading') return 'Получаем данные…'
    if (state.phase === 'error') return ''
    if (state.phase === 'unavailable') return key === 'satellite' ? 'Спутниковые снимки пока недоступны.' : key === 'air' ? 'Данные о станциях и наблюдениях пока недоступны.' : 'Данные об объектах недоступны.'
    if (key === 'poi') return partial(key) ? 'Данные загружены частично' : 'Данные загружены'
    if (key === 'satellite' && satelliteData.value) {
        const selected = satelliteData.value.selected
        if (selected.reason === 'DATE_NOT_SELECTED') {
            const catalog = satelliteCatalogLabel(satelliteData.value)
            return satelliteDates.value.length
                ? `${catalog}. Выберите дату во вкладке «NDVI» — каталог ещё не является наблюдением.`
                : 'В каталоге нет пригодных дат для этого круга.'
        }
        if (selected.reason === 'DATE_NOT_IN_CATALOG') return `${formatObservationDate(selected.date)} отсутствует в каталоге для этого круга.`
        if (selected.status === 'READY') return ''
        return `${formatObservationDate(selected.date)}: ${satelliteReasonLabel(selected.reason)}.`
    }
    if (key === 'air' && air.value?.status === 'READY') {
        const stations = air.value.data.stations
        return stations.length ? 'Расстояния до станций неизвестны.' : 'В используемом справочнике станции не найдены.'
    }
    return 'Данных нет.'
}

const cards = computed(() => keys.value.map(key => {
    const { phase } = props.blocks[key]
    return {
        key, phase, status: status(key), showStatus: showCardStatus(key), summary: summary(key),
        retry: hasFailure(key) ? retryLabels[key] : null,
        cancelled: props.cancelledBlocks.includes(key),
        disabled: !props.canLoad || phase === 'loading' || key === 'satellite' && !props.canLoadSatellite,
        recalculate: key === 'satellite' && props.satelliteNeedsRadius,
        partial: partial(key),
    }
}))

const airAction = computed(() => props.cancelledBlocks.includes('air') && props.blocks.air.phase === 'idle' ? 'Загрузить воздух' : 'Обновить')
function reloadAirSummary() {
    airHeading.value?.focus()
    emit('load', 'air')
}
</script>

<template>
    <div v-if="tab === 'air'" class="pa-nearby-heading">
        <h2 ref="airHeading" class="pa-title" tabindex="-1">{{ names.air }}</h2>
        <PlaceAnalysisGuide topic="air" />
        <button v-if="!hasFailure('air')" id="pa-load-air" class="pa-card__refresh" type="button"
            :disabled="!canLoad || blocks.air.phase === 'loading'" :aria-label="airAction" :title="airAction"
            @click="reloadAirSummary"><RotateCw :size="18" aria-hidden="true" /></button>
    </div>
    <div v-else-if="tab === 'objects'" class="pa-nearby-heading">
        <h2 class="pa-title">{{ names.poi }}</h2>
        <PlaceAnalysisGuide topic="objects" />
        <button v-if="poi?.status === 'READY' && !hasFailure('poi')" id="pa-load-poi" class="pa-card__refresh" type="button"
            aria-label="Обновить объекты" title="Обновить объекты" :disabled="!canLoad || blocks.poi.phase === 'loading'"
            @click="emit('load', 'poi')"><RotateCw :size="18" aria-hidden="true" /></button>
    </div>
    <div v-else-if="tab === 'satellite'" class="pa-nearby-heading">
        <h2 class="pa-title">{{ names.satellite }}</h2>
        <PlaceAnalysisGuide topic="satellite" :coverage="satelliteNeedsRadius || satelliteStaleRadius !== null ? undefined : selectedSatellite?.coverage" />
        <button v-if="!satelliteNeedsRadius && !satelliteLoadFailed && !satelliteImageUnavailable && !cancelledBlocks.includes('satellite')"
            id="pa-load-satellite" class="pa-card__refresh" type="button" aria-label="Обновить растительность" title="Обновить растительность"
            :disabled="!canLoad || !canLoadSatellite || blocks.satellite.phase === 'loading'" @click="emit('load', 'satellite')">
            <RotateCw :size="18" aria-hidden="true" />
        </button>
    </div>
    <SatelliteRecalculation v-if="tab === 'satellite' && satelliteNeedsRadius" :previous="oldSatelliteSummary" :radius="appliedRadius"
        :loading="blocks.satellite.phase === 'loading'" :failed="blocks.satellite.phase === 'error'"
        :disabled="!canLoad || !canLoadSatellite" @reload="emit('load', 'satellite')" />
    <div v-if="tab === 'satellite'" v-show="!satelliteNeedsRadius">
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
            <button class="pa-outline" type="button" :disabled="!canLoad || !canLoadSatellite"
                @click="emit('load', 'satellite')">{{ satelliteImageUnavailable ? 'Повторить загрузку изображений' : retryLabels.satellite }}</button>
        </div>
        <p v-if="satelliteInfo && !satelliteDates.length" class="pa-note">В каталоге нет пригодных для этого круга дат.</p>
    </div>
    <AnalysisOverview v-if="keys.length" :cards="cards" :navigable="tab === 'overview'"
        :poi="poi" :enabled-categories="enabledCategories"
        :nearest-station="nearestStation" :wind="wind" :satellite="satelliteData" :bounds="blocks.satellite.response?.analysis_bounds" :radius="appliedRadius" @open="emit('open', $event)" @load="emit('load', $event)">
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
                    <p v-if="blocks.poi.response?.blocks.poi?.status !== 'READY' && poi.dining?.data">Данные об общепите доступны.</p>
                    <p v-else>Показаны загруженные ранее объекты.</p>
                </template>
            </div>
            <button id="pa-load-poi" class="pa-outline" type="button" :disabled="!canLoad" @click="emit('load', 'poi')">{{ retryLabels.poi }}</button>
        </div>
        <p v-else-if="blocks.poi.phase === 'loading'" class="pa-note" role="status">Обновляем объекты…</p>
        <p v-if="foodSource(poi) === 'OSM'" class="pa-note">Общепит по OpenStreetMap · без цен. Выберите «Кафе и рестораны» в категориях.</p>
        <p v-else-if="poi.dining?.status === 'UNAVAILABLE'" class="pa-note">Данные об общепите недоступны.</p>
        <p class="pa-found-summary" :class="{ 'pa-stop-found': category === 'official_stop' && stopSummary?.found_count != null && !['ERROR', 'UNAVAILABLE'].includes(poi.availability_by_category?.official_stop?.status ?? '') }" role="status">{{ foundSummary }}</p>
        <PoiCategoryChart :poi="poi" :enabled-categories="enabledCategories">
            <PoiCategorySettings v-model:open="categorySettingsOpen" :enabled="enabledCategories"
                :available="availableCategories" :availability="poi.availability_by_category" @preset="emit('preset', $event)"
                @toggle="emit('toggle-category', $event)">
                <div class="pa-nearby-select">
                    <select class="pa-nearby-filter" aria-label="Категории объектов" :value="category" :disabled="!enabledCategories.length"
                        @change="emit('category', ($event.target as HTMLSelectElement).value as PoiCategory | 'all')">
                        <option value="all">{{ !enabledCategories.length ? 'Нет категорий' : enabledCategories.length < availableCategories.length ? 'Все выбранные' : 'Все категории' }}</option>
                        <option v-for="key in enabledCategories" :key="key" :value="key">{{ categoryMeta[key].label }} ({{ poiCategoryCount(poi.data, key) ?? '—' }})</option>
                    </select>
                </div>
            </PoiCategorySettings>
        </PoiCategoryChart>
        <slot v-if="category === 'food'" name="dining" />
        <template v-for="categoryKey in visibleCategories" :key="categoryKey">
            <p v-if="poi.availability_by_category?.[categoryKey]?.status !== undefined && poi.availability_by_category[categoryKey].status !== 'READY'" class="pa-note" role="status">{{ categoryMeta[categoryKey].label }}: {{ poi.availability_by_category[categoryKey].status === 'ERROR' ? 'Ошибка категории' : 'Категория недоступна' }}: {{ poi.availability_by_category[categoryKey].message }}</p>
            <p v-if="categoryKey === 'official_stop' && unlocatedStops" class="pa-note pa-stop-unlocated">В исходном наборе {{ unlocatedStops }} {{ unlocatedWord }} без координат. Неизвестно, относятся ли они к этой окрестности</p>
        </template>
        <PoiResultList v-bind="poiList" :empty="!!emptyPoiSummary" :all-categories="category === 'all'"
            @poi="emit('poi', $event)" @highlight-poi="(id, origin) => emit('highlight-poi', id, origin)" />
    </template>
    <template v-if="tab === 'air'">
        <div v-if="hasFailure('air')" class="pa-alert pa-alert--error pa-alert--retry pa-analysis-retry">
            <TriangleAlert :size="16" aria-hidden="true" />
            <div role="status">
                <strong class="pa-air-block-status">{{ blocks.air.phase === 'unavailable' ? summary('air') : status('air') }}</strong>
                <p v-if="air?.status === 'READY'">Показаны данные предыдущей загрузки. Они могли устареть.</p>
            </div>
            <button id="pa-load-air" class="pa-outline" type="button" :disabled="!canLoad" @click="reloadAirSummary">{{ retryLabels.air }}</button>
        </div>
        <p v-else-if="blocks.air.phase !== 'ready'" class="pa-note pa-air-block-status" role="status">{{ status('air') }}</p>
        <template v-if="stations.length">
            <slot name="air-history" :stations="stations" :nearest-station="nearestStation"
                :expanded="allStationsOpen" :set-expanded="setStationsExpanded" />
        </template>
        <p v-else-if="blocks.air.phase === 'ready'" class="pa-note" role="status">В локальном выпуске нет станций.</p>
    </template>
</template>
