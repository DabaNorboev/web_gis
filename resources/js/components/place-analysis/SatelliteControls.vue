<script setup lang="ts">
import { computed } from 'vue'
import { CalendarDays, Map as MapIcon } from '@lucide/vue'
import type { SatelliteMode } from '@/place-analysis'
import type { SatelliteData } from '@/types/placeAnalysis'
import { formatObservationDate } from '@/utils/satellite'

const props = defineProps<{
    catalog: SatelliteData | null
    disabled: boolean
    satelliteMode: SatelliteMode
    date: string
    ndviAvailable: boolean
    previewAvailable: boolean
    previewVisible: boolean
}>()
const emit = defineEmits<{
    date: [value: string]
    'satellite-mode': [value: SatelliteMode]
    preview: []
}>()
const opacity = defineModel<number>('opacity', { required: true })
const satelliteDates = computed(() => props.catalog?.available_dates ?? [])
const selectedDateKnown = computed(() => !props.date || satelliteDates.value.some(value => value.date === props.date))
const selectedDateInCatalog = computed(() => props.catalog?.releases.some(release => release.date === props.date))
</script>

<template>
    <div v-if="date" class="pa-sat-mode" role="group" aria-label="Вид спутниковых данных">
        <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'snapshot' }" type="button"
            :aria-pressed="satelliteMode === 'snapshot'" @click="emit('satellite-mode', 'snapshot')">Снимок</button>
        <button class="pa-sat-mode__button" :class="{ 'is-active': satelliteMode === 'ndvi' }" type="button"
            :disabled="!ndviAvailable" :aria-pressed="satelliteMode === 'ndvi'" @click="emit('satellite-mode', 'ndvi')">NDVI</button>
    </div>
    <p v-if="date && catalog?.selected.date === date && catalog.selected.layers?.['true-color'] && !catalog.selected.layers.ndvi" class="pa-note" role="status">Для этой даты слой NDVI недоступен. Снимок доступен.</p>
    <div v-if="satelliteDates.length || date" class="pa-sat-controls">
        <div class="pa-sat-fields">
            <div class="pa-field pa-sat-field pa-sat-field--date">
                <label class="pa-sat-field__label" for="pa-sat-date"><CalendarDays :size="16" aria-hidden="true" />Дата снимка</label>
                <select id="pa-sat-date" aria-label="Дата снимка" class="pa-select" :value="date" :disabled="disabled" @change="emit('date', ($event.target as HTMLSelectElement).value)">
                    <option value="" disabled>Выберите дату</option>
                    <option v-for="available in satelliteDates" :key="available.date" :value="available.date">{{ formatObservationDate(available.date) }}{{ available.warnings.length ? ' · ограничение' : '' }}</option>
                    <option v-if="date && !selectedDateKnown" :value="date">{{ formatObservationDate(date) }}{{ selectedDateInCatalog ? '' : ' · нет в каталоге' }}</option>
                </select>
            </div>
            <label v-if="previewAvailable" class="pa-field pa-sat-field">
                <span class="pa-sat-field__label">Непрозрачность · {{ Math.round(opacity * 100) }}%</span>
                <input v-model.number="opacity" aria-label="Непрозрачность на карте" type="range" min="0" max="1" step="0.05">
            </label>
        </div>
    </div>
    <div v-if="previewAvailable" class="pa-sat-actions">
        <button type="button"
            class="pa-outline pa-sat-preview" @click="emit('preview')">
            <MapIcon :size="16" aria-hidden="true" />
            {{ previewVisible
                ? (satelliteMode === 'ndvi' ? 'Скрыть NDVI на карте' : 'Скрыть снимок на карте')
                : (satelliteMode === 'ndvi' ? 'Показать NDVI на карте' : 'Показать снимок на карте') }}
        </button>
    </div>
</template>
