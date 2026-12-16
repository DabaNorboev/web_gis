<script setup lang="ts">
import { computed } from 'vue'
import { CalendarDays, Map as MapIcon, Scan } from '@lucide/vue'
import type { SatelliteMode } from '@/place-analysis'
import type { SatelliteData, SatelliteDateComparison } from '@/types/placeAnalysis'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate } from '@/utils/satellite'

const props = defineProps<{
    catalog: SatelliteData | null
    swipe?: { earlier: string; later: string; pair: SatelliteDateComparison | null; available: boolean; active: boolean }
    failed: boolean
    disabled: boolean
    satelliteMode: SatelliteMode
    satelliteScope: 'territory' | 'circle'
    appliedRadius: number
    date: string
    previewAvailable: boolean
    previewVisible: boolean
}>()
const emit = defineEmits<{
    date: [value: string]
    'satellite-mode': [value: SatelliteMode]
    'satellite-scope': [value: 'territory' | 'circle']
    preview: []
    'swipe-date': [side: 'earlier' | 'later', date: string]
    'toggle-swipe': []
}>()
const satelliteDates = computed(() => props.catalog?.available_dates ?? [])
const swipeDates = computed(() => [...satelliteDates.value].sort((a, b) => a.date.localeCompare(b.date)))
const deltaFormat = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const selectedDateKnown = computed(() => !props.date || satelliteDates.value.some(value => value.date === props.date))
const selectedDateInCatalog = computed(() => props.catalog?.releases.some(release => release.date === props.date))
const comparableSatelliteDates = computed(() => {
    if (props.failed || satelliteDates.value.length < 2) return []
    const available = new Set(satelliteDates.value.map(release => release.date))
    return props.catalog?.releases.filter(release => available.has(release.date)) ?? []
})
</script>

<template>
    <div class="pa-sat-mode" role="group" aria-label="Вид спутниковых данных">
        <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'snapshot' }" type="button"
            :aria-pressed="satelliteMode === 'snapshot'" @click="emit('satellite-mode', 'snapshot')">Снимок</button>
        <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'ndvi' }" type="button"
            :aria-pressed="satelliteMode === 'ndvi'" @click="emit('satellite-mode', 'ndvi')">NDVI</button>
    </div>
    <div class="pa-sat-controls">
        <div class="pa-sat-fields" :class="{ 'pa-sat-fields--single': swipe?.active }">
            <div v-if="!swipe?.active" class="pa-field pa-sat-field pa-sat-field--date">
                <label class="pa-sat-field__label" for="pa-sat-date"><CalendarDays :size="16" aria-hidden="true" />Дата снимка</label>
                <select id="pa-sat-date" class="pa-select" :value="date" :disabled="disabled" @change="emit('date', ($event.target as HTMLSelectElement).value)">
                    <option value="">Выберите дату</option>
                    <option v-for="available in satelliteDates" :key="available.date" :value="available.date">{{ formatObservationDate(available.date) }}{{ available.warnings.length ? ' · ограничение' : '' }}</option>
                    <option v-if="date && !selectedDateKnown" :value="date">{{ formatObservationDate(date) }}{{ selectedDateInCatalog ? '' : ' · нет в каталоге' }}</option>
                </select>
            </div>
            <div class="pa-field pa-sat-field pa-sat-field--scope">
                <label class="pa-sat-field__label" for="pa-sat-scope"><Scan :size="16" aria-hidden="true" />Область на карте</label>
                <select id="pa-sat-scope" class="pa-select" :value="satelliteScope"
                    @change="emit('satellite-scope', ($event.target as HTMLSelectElement).value as 'territory' | 'circle')">
                    <option value="circle">Только круг анализа</option>
                    <option value="territory">Вся подготовленная территория</option>
                </select>
            </div>
        </div>
    </div>
    <div v-if="previewAvailable || (swipe && comparableSatelliteDates.length > 1)" class="pa-sat-actions">
    <button v-if="previewAvailable && !swipe?.active" type="button"
        class="pa-outline pa-sat-preview" @click="emit('preview')">
        <MapIcon :size="16" aria-hidden="true" />
        {{ previewVisible
            ? (satelliteMode === 'ndvi' ? 'Скрыть NDVI на карте' : 'Скрыть снимок на карте')
            : (satelliteMode === 'ndvi' ? 'Показать NDVI на карте' : 'Показать снимок на карте') }}
    </button>
    <button v-if="swipe && comparableSatelliteDates.length > 1" id="pa-toggle-ndvi-swipe" type="button"
        class="pa-outline pa-sat-preview" :disabled="disabled || !swipe.available"
        @click="emit('toggle-swipe')">{{ swipe.active ? 'Закрыть шторку' : 'Открыть шторку NDVI на карте' }}</button>
    </div>
    <details v-show="comparableSatelliteDates.length > 1" class="pa-sat-details">
        <summary>Сравнить даты</summary>
        <table class="pa-sat-comparison">
            <caption>Растительность в круге {{ appliedRadius }} м</caption>
            <thead>
                <tr><th scope="col">Дата снимка</th><th scope="col">Средний индекс NDVI</th><th scope="col">Доля пригодных пикселей</th></tr>
            </thead>
            <tbody>
                <tr v-for="release in comparableSatelliteDates" :key="release.date">
                    <th scope="row">
                        <button class="pa-sat-comparison__date" type="button" :aria-pressed="date === release.date"
                            :disabled="disabled" @click="emit('date', release.date)">{{ formatObservationDate(release.date) }}</button>
                        <span v-if="release.warnings.length" class="pa-sat-comparison__warning">С ограничением</span>
                    </th>
                    <td>{{ formatMeanNdvi(release.mean_ndvi) }}</td>
                    <td>{{ release.coverage ? formatCircleFraction(release.coverage.usable_fraction) : '—' }}</td>
                </tr>
            </tbody>
        </table>
        <p class="pa-note">Процент показывает, для какой части круга есть пригодные данные снимка.</p>
    </details>
        <section v-if="swipe && comparableSatelliteDates.length > 1" class="pa-ndvi-pair" aria-label="Сравнение NDVI">
            <h3>Сравнение NDVI в круге {{ appliedRadius }} м</h3>
            <div v-if="swipeDates.length > 2" class="pa-ndvi-pair__dates">
                <label>Дата слева
                    <select class="pa-select" :value="swipe.earlier" :disabled="disabled"
                        @change="emit('swipe-date', 'earlier', ($event.target as HTMLSelectElement).value)">
                        <option v-for="item in swipeDates.filter(item => item.date < swipe!.later)" :key="item.date" :value="item.date">{{ formatObservationDate(item.date) }}</option>
                    </select>
                </label>
                <label>Дата справа
                    <select class="pa-select" :value="swipe.later" :disabled="disabled"
                        @change="emit('swipe-date', 'later', ($event.target as HTMLSelectElement).value)">
                        <option v-for="item in swipeDates.filter(item => item.date > swipe!.earlier)" :key="item.date" :value="item.date">{{ formatObservationDate(item.date) }}</option>
                    </select>
                </label>
            </div>
            <p v-if="swipe.pair && !disabled" class="pa-ndvi-pair__result">
                <strong>Разница NDVI между снимками: {{ swipe.pair.delta_ndvi === null ? '—' : deltaFormat.format(swipe.pair.delta_ndvi) }}</strong>
                <span v-if="swipe.pair.common_pixels">{{ formatObservationDate(swipe.earlier) }}: {{ formatMeanNdvi(swipe.pair.earlier_mean_ndvi) }} → {{ formatObservationDate(swipe.later) }}: {{ formatMeanNdvi(swipe.pair.later_mean_ndvi) }}. Общие пригодные пиксели: {{ formatCircleFraction(swipe.pair.common_fraction) }} круга. Разница рассчитана до округления.</span>
                <span v-else>В этом круге нет пикселей, пригодных на обеих датах.</span>
            </p>
            <p v-else-if="!disabled">Разница по общим пикселям недоступна.</p>
            <p v-if="!disabled && !swipe.available">Для шторки нужны слои обеих дат.</p>
            <p v-if="swipe.pair?.common_pixels && !disabled">Сезон и условия съёмки тоже влияют на NDVI. Разница сама по себе не доказывает изменение растительности.</p>
        </section>
</template>
