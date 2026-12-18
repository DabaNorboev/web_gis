<script setup lang="ts">
import { observationDate } from '@/utils/observationDate'
import { computed, useTemplateRef, watch } from 'vue'
import { CalendarDays, Map as MapIcon, Scan } from '@lucide/vue'
import type { SatelliteMode } from '@/place-analysis'
import type { SatelliteData } from '@/types/placeAnalysis'
import type { useSatelliteDateSwipe } from '@/composables/useSatelliteDateSwipe'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate, satelliteWarningMessages } from '@/utils/satellite'

const props = defineProps<{
    catalog: SatelliteData | null
    swipe: { dateB: string; pair: ReturnType<typeof useSatelliteDateSwipe>['pair']['value']; available: boolean }
    failed: boolean
    loading: boolean
    disabled: boolean
    satelliteMode: SatelliteMode
    satelliteScope: 'territory' | 'circle'
    appliedRadius: number
    date: string
    classMode?: boolean
    previewAvailable: boolean
    previewVisible: boolean
}>()
const emit = defineEmits<{
    date: [value: string]
    'satellite-mode': [value: SatelliteMode]
    'satellite-scope': [value: 'territory' | 'circle']
    preview: []
    'date-b': [date: string]
    swap: []
}>()
const opacity = defineModel<number>('opacity', { required: true })
const comparisonHeading = useTemplateRef('comparisonHeading')
const swapButton = useTemplateRef('swapButton')
watch(() => props.loading ? '' : props.swipe.dateB, date => {
    // Keep an unrelated focus change during loading, including focus on the map divider.
    if (!date || !comparisonHeading.value) return
    if (document.activeElement?.id === 'pa-sat-date-b' || document.activeElement === swapButton.value) {
        comparisonHeading.value.focus({ preventScroll: true })
        comparisonHeading.value.scrollIntoView({ block: 'start' })
    }
}, { flush: 'post' })
const satelliteDates = computed(() => props.catalog?.available_dates ?? [])
const warningsB = computed(() => satelliteWarningMessages(satelliteDates.value.find(item => item.date === props.swipe.dateB)))
function deltaLabel(delta: number | null) {
    if (delta === null) return '—'
    const digits = delta !== 0 && Math.abs(delta) < 0.01 ? 3 : 2
    if (delta !== 0 && Math.abs(delta) < 0.0005) return delta > 0 ? 'от 0 до +0,001' : 'от −0,001 до 0'
    return new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: digits, signDisplay: 'exceptZero' }).format(delta)
}
const selectedDateKnown = computed(() => !props.date || satelliteDates.value.some(value => value.date === props.date))
const selectedDateInCatalog = computed(() => props.catalog?.releases.some(release => release.date === props.date))
const comparableSatelliteDates = computed(() => {
    if (props.failed || satelliteDates.value.length < 2) return []
    const available = new Set(satelliteDates.value.map(release => release.date))
    return props.catalog?.releases.filter(release => available.has(release.date)) ?? []
})
</script>

<template>
    <section v-if="swipe.dateB && comparableSatelliteDates.length > 1" class="pa-ndvi-pair" aria-label="Сравнение NDVI">
        <h3 ref="comparisonHeading" tabindex="-1">Сравнение NDVI в круге {{ appliedRadius }} м</h3>
        <p class="pa-ndvi-direction">
            А · {{ formatObservationDate(date) }} → Б · {{ formatObservationDate(swipe.dateB) }}
            <strong v-if="date > swipe.dateB">Обратный порядок дат</strong>
        </p>
        <p v-if="date.slice(5, 7) !== swipe.dateB.slice(5, 7)" class="pa-ndvi-season">
            <strong>Снимки за разные месяцы.</strong> Разница NDVI может быть связана с сезонностью и условиями съёмки.
        </p>
        <p v-else>На разницу влияют сезон и условия съёмки.</p>
        <p v-if="loading" role="status">Загружаем данные для сравнения…</p>
        <div v-else-if="swipe.pair && !disabled" class="pa-ndvi-pair__result">
            <template v-if="swipe.pair.common_pixels">
                <div class="pa-ndvi-delta">Разница NDVI (Б − А) <strong>{{ deltaLabel(swipe.pair.delta_ndvi) }}</strong></div>
                <p>Средние по общим пикселям · {{ formatCircleFraction(swipe.pair.common_fraction) }} круга</p>
                <dl class="pa-ndvi-dates" aria-label="Средний NDVI по общим пикселям">
                    <div><dt>А · {{ observationDate(date) }}</dt><dd>{{ formatMeanNdvi(swipe.pair.meanA) }}</dd></div>
                    <div><dt>Б · {{ observationDate(swipe.dateB) }}</dt><dd>{{ formatMeanNdvi(swipe.pair.meanB) }}</dd></div>
                </dl>
            </template>
            <p v-else>В этом круге нет пикселей, пригодных на обеих датах. Разница NDVI неизвестна.</p>
        </div>
        <p v-else-if="!disabled">Разница по общим пикселям недоступна.</p>
        <div v-if="!disabled && warningsB.length" class="pa-alert pa-alert--warning" role="status">
            <div>
                <strong>Б · {{ observationDate(swipe.dateB) }}</strong>
                <p v-for="message in warningsB" :key="message">{{ message }}</p>
            </div>
        </div>
        <slot />
        <p v-if="!loading && !classMode && !disabled && !swipe.available">Для шторки нужны слои обеих дат.</p>
    </section>
    <div class="pa-sat-mode" role="group" aria-label="Вид спутниковых данных">
        <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'snapshot' }" type="button"
            :aria-pressed="satelliteMode === 'snapshot'" @click="emit('satellite-mode', 'snapshot')">Снимок</button>
        <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'ndvi' }" type="button"
            :aria-pressed="satelliteMode === 'ndvi'" @click="emit('satellite-mode', 'ndvi')">NDVI</button>
    </div>
    <div class="pa-sat-controls">
        <div class="pa-sat-fields">
            <div class="pa-field pa-sat-field pa-sat-field--date">
                <label class="pa-sat-field__label" for="pa-sat-date"><CalendarDays :size="16" aria-hidden="true" />Дата снимка А</label>
                <select id="pa-sat-date" aria-label="Дата снимка" aria-description="Основная дата А, слева на шторке" class="pa-select" :value="date" :disabled="disabled" @change="emit('date', ($event.target as HTMLSelectElement).value)">
                    <option value="">Выберите дату</option>
                    <option v-for="available in satelliteDates.filter(item => item.date !== swipe.dateB)" :key="available.date" :value="available.date">{{ formatObservationDate(available.date) }}{{ available.warnings.length ? ' · ограничение' : '' }}</option>
                    <option v-if="date && !selectedDateKnown" :value="date">{{ formatObservationDate(date) }}{{ selectedDateInCatalog ? '' : ' · нет в каталоге' }}</option>
                </select>
            </div>
            <div v-if="comparableSatelliteDates.length > 1" class="pa-field pa-sat-field pa-sat-field--date">
                <label class="pa-sat-field__label" for="pa-sat-date-b"><CalendarDays :size="16" aria-hidden="true" />Дата Б</label>
                <select id="pa-sat-date-b" aria-description="Дата сравнения, справа на шторке" class="pa-select" :value="swipe.dateB" :disabled="disabled || !date || !selectedDateKnown"
                    @change="emit('date-b', ($event.target as HTMLSelectElement).value)">
                    <option value="">Без сравнения</option>
                    <option v-for="item in satelliteDates.filter(item => item.date !== date)" :key="item.date" :value="item.date">
                        {{ formatObservationDate(item.date) }}{{ item.warnings.length ? ' · ограничение' : '' }}
                    </option>
                </select>
            </div>
            <div class="pa-field pa-sat-field pa-sat-field--scope">
                <label class="pa-sat-field__label" for="pa-sat-scope"><Scan :size="16" aria-hidden="true" />Область на карте</label>
                <select id="pa-sat-scope" class="pa-select" :disabled="classMode" :value="classMode ? 'circle' : satelliteScope"
                    @change="emit('satellite-scope', ($event.target as HTMLSelectElement).value as 'territory' | 'circle')">
                    <option value="circle">Только круг анализа</option>
                    <option value="territory">Вся подготовленная территория</option>
                </select>
            </div>
            <label class="pa-field pa-sat-field">
                <span class="pa-sat-field__label">Непрозрачность · {{ Math.round(opacity * 100) }}%</span>
                <input v-model.number="opacity" aria-label="Непрозрачность на карте" type="range" min="0" max="1" step="0.05">
            </label>
        </div>
    </div>
    <div v-if="previewAvailable || swipe.dateB" class="pa-sat-actions">
        <button v-if="previewAvailable" type="button"
            class="pa-outline pa-sat-preview" @click="emit('preview')">
            <MapIcon :size="16" aria-hidden="true" />
            {{ previewVisible
                ? (satelliteMode === 'ndvi' ? 'Скрыть NDVI на карте' : 'Скрыть снимок на карте')
                : (satelliteMode === 'ndvi' ? 'Показать NDVI на карте' : 'Показать снимок на карте') }}
        </button>
        <template v-if="swipe.dateB">
            <button ref="swapButton" type="button" class="pa-outline" :disabled="disabled" @click="emit('swap')">Поменять А и Б</button>
            <button type="button" class="pa-outline" @click="emit('date-b', '')">Убрать Б</button>
        </template>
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
                            :disabled="disabled" @click="release.date === swipe.dateB ? emit('swap') : emit('date', release.date)">{{ formatObservationDate(release.date) }}</button>
                        <span v-if="release.warnings.length" class="pa-sat-comparison__warning">С ограничением</span>
                    </th>
                    <td>{{ formatMeanNdvi(release.mean_ndvi) }}</td>
                    <td>{{ release.coverage ? formatCircleFraction(release.coverage.usable_fraction) : '—' }}</td>
                </tr>
            </tbody>
        </table>
        <p class="pa-note">Процент показывает, для какой части круга есть пригодные данные снимка.</p>
    </details>
</template>
