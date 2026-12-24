<script setup lang="ts">
import { observationDate } from '@/utils/observationDate'
import { computed, ref } from 'vue'
import { CalendarDays, Columns2, Eye, EyeOff, Table2, ChartLine } from '@lucide/vue'
import type { SatelliteMode } from '@/place-analysis'
import SatelliteObservation from './SatelliteObservation.vue'
import PlaceNdviLegend from './PlaceNdviLegend.vue'
import NdviHistory from './NdviHistory.vue'
import type { SatelliteData, SatelliteLegend, SatelliteSelected } from '@/types/placeAnalysis'
import type { useSatelliteDateSwipe } from '@/composables/useSatelliteDateSwipe'
import { formatCircleFraction, formatMeanNdvi, formatObservationDate, satelliteReasonLabel, satelliteWarningMessages } from '@/utils/satellite'

const props = defineProps<{
    catalog: SatelliteData | null
    observation?: SatelliteSelected
    legend: SatelliteLegend | null
    swipe: { dateB: string; pair: ReturnType<typeof useSatelliteDateSwipe>['pair']['value']; available: boolean }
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
    'date-b': [date: string]
    swap: []
}>()
const bands = defineModel<number[]>('bands', { required: true })
const tableOpen = ref(false)
const previewLabel = computed(() => {
    const layer = props.satelliteMode === 'ndvi' ? 'NDVI' : 'снимок'
    return `${props.previewVisible ? 'Скрыть' : 'Показать'} ${layer} на карте`
})
const opacity = defineModel<number>('opacity', { required: true })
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
const historyDates = computed(() => props.failed ? []
    : [...(props.catalog?.releases ?? [])].sort((a, b) => a.date.localeCompare(b.date)))
const canCompare = computed(() => !props.failed && satelliteDates.value.length > 1)
</script>

<template>
    <div class="pa-sat-controls">
        <div class="pa-sat-dates">
            <label class="pa-sat-picker">
                <CalendarDays :size="16" aria-hidden="true" />
                <select id="pa-sat-date" aria-label="Дата снимка" aria-description="Основная дата А, слева на шторке" class="pa-select" :value="date" :disabled="disabled" @change="emit('date', ($event.target as HTMLSelectElement).value)">
                    <option value="">Выберите дату</option>
                    <option v-for="available in satelliteDates.filter(item => item.date !== swipe.dateB)" :key="available.date" :value="available.date">{{ observationDate(available.date) }}{{ available.warnings.length ? ' · ограничение' : '' }}</option>
                    <option v-if="date && !selectedDateKnown" :value="date">{{ observationDate(date) }}{{ selectedDateInCatalog ? '' : ' · нет в каталоге' }}</option>
                </select>
            </label>
            <label v-if="canCompare" class="pa-sat-picker">
                <Columns2 :size="16" aria-hidden="true" />
                <select id="pa-sat-date-b" aria-label="Дата Б" aria-description="Сравнить даты. Дата Б справа на шторке" class="pa-select" :value="swipe.dateB" :disabled="disabled || !date || !selectedDateKnown"
                    @change="emit('date-b', ($event.target as HTMLSelectElement).value)">
                    <option value="">{{ swipe.dateB ? 'Без сравнения' : 'Сравнить даты' }}</option>
                    <option v-for="item in satelliteDates.filter(item => item.date !== date)" :key="item.date" :value="item.date">
                        {{ observationDate(item.date) }}{{ item.warnings.length ? ' · ограничение' : '' }}
                    </option>
                </select>
            </label>
        </div>
    </div>
    <SatelliteObservation v-if="observation" :selected="observation" :radius="appliedRadius" />
    <section v-if="swipe.dateB && canCompare" class="pa-ndvi-pair" aria-label="Сравнение NDVI">
        <h3>Сравнение NDVI в круге {{ appliedRadius }} м</h3>
        <div v-if="swipe.pair && !disabled" class="pa-ndvi-pair__result">
            <template v-if="swipe.pair.common_pixels">
                <div class="pa-ndvi-delta">Разница NDVI (Б − А) <strong>{{ deltaLabel(swipe.pair.delta_ndvi) }}</strong></div>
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
        <p v-if="!disabled && !swipe.available">Для шторки нужны слои обеих дат.</p>
    </section>
    <div v-if="swipe.dateB" class="pa-sat-actions">
        <button type="button" class="pa-outline" :disabled="disabled" @click="emit('swap')">Поменять А и Б</button>
        <button type="button" class="pa-outline" @click="emit('date-b', '')">Убрать Б</button>
    </div>
    <section class="pa-sat-map" aria-label="Спутниковый слой">
        <div class="pa-sat-toolbar">
            <div class="pa-sat-mode" role="group" aria-label="Вид спутниковых данных">
                <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'snapshot' }" type="button"
                    :aria-pressed="satelliteMode === 'snapshot'" @click="emit('satellite-mode', 'snapshot')">Снимок</button>
                <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'ndvi' }" type="button"
                    :aria-pressed="satelliteMode === 'ndvi'" @click="emit('satellite-mode', 'ndvi')">NDVI</button>
            </div>
            <button v-if="previewAvailable" type="button" class="pa-sat-preview" :aria-pressed="previewVisible"
                :aria-label="previewLabel" :title="previewLabel" @click="emit('preview')">
                <component :is="previewVisible ? Eye : EyeOff" :size="19" aria-hidden="true" />
            </button>
        </div>
        <section v-if="legend && observation && observation.reason !== 'DATE_NOT_SELECTED' && observation.reason !== 'DATE_NOT_IN_CATALOG'"
            aria-label="Цвета NDVI на карте">
            <h3 class="pa-legend__title">Шкала NDVI</h3>
            <PlaceNdviLegend v-model:bands="bands" :observation="observation" :legend="legend" class="pa-ndvi-legend--compact" />
        </section>
        <div class="pa-sat-fields">
            <label for="pa-sat-scope">Область</label>
            <select id="pa-sat-scope" class="pa-select" aria-label="Область на карте" :value="satelliteScope"
                @change="emit('satellite-scope', ($event.target as HTMLSelectElement).value as 'territory' | 'circle')">
                <option value="circle">Круг анализа</option>
                <option value="territory">Вся подготовленная территория</option>
            </select>
            <label for="pa-sat-opacity">Непрозрачность</label>
            <div class="pa-sat-opacity">
                <input id="pa-sat-opacity" v-model.number="opacity" aria-label="Непрозрачность на карте" type="range" min="0" max="1" step="0.05">
                <output for="pa-sat-opacity">{{ Math.round(opacity * 100) }}%</output>
            </div>
        </div>
    </section>
    <section v-show="!swipe.dateB && historyDates.length > 1" class="pa-sat-details" aria-label="NDVI по датам">
        <div class="pa-sat-toolbar">
            <h3>NDVI по датам</h3>
            <button type="button" class="pa-outline" @click="tableOpen = !tableOpen">
                <component :is="tableOpen ? ChartLine : Table2" :size="15" aria-hidden="true" />
                {{ tableOpen ? 'График' : 'Таблица' }}
            </button>
        </div>
        <NdviHistory v-if="!tableOpen && !swipe.dateB && historyDates.length > 1"
            :releases="historyDates" :date="date" />
        <table v-show="tableOpen" class="pa-sat-comparison">
            <caption>Растительность в круге {{ appliedRadius }} м</caption>
            <thead>
                <tr><th scope="col">Дата снимка</th><th scope="col">Средний индекс NDVI</th><th scope="col">Доля пригодных пикселей</th></tr>
            </thead>
            <tbody>
                <tr v-for="release in historyDates" :key="release.date">
                    <th scope="row">
                        <button v-if="release.status === 'READY' && satelliteDates.some(item => item.date === release.date)"
                            class="pa-sat-comparison__date" type="button" :aria-pressed="date === release.date"
                            :disabled="disabled" @click="emit('date', release.date)">{{ formatObservationDate(release.date) }}</button>
                        <span v-else>{{ formatObservationDate(release.date) }}</span>
                        <span v-if="release.warnings.length" class="pa-sat-comparison__warning">С ограничением</span>
                    </th>
                    <td v-if="release.mean_ndvi !== null">{{ formatMeanNdvi(release.mean_ndvi) }}</td>
                    <td v-else class="pa-sat-missing">{{ satelliteReasonLabel(release.mean_ndvi_reason) }}</td>
                    <td>{{ release.coverage ? formatCircleFraction(release.coverage.usable_fraction) : '—' }}</td>
                </tr>
            </tbody>
        </table>
    </section>
</template>
