<script setup lang="ts">
import { computed } from 'vue'
import type { ComparisonSide } from '@/composables/usePlaceComparison'
import type { ComparisonResultColumn } from './comparisonColumn'
import { compareStationReadings } from '@/utils/placeComparisonMetrics'
import { comparisonDistanceLabel, type PlaceComparisonSummary } from '@/utils/placeComparisonSummary'

const props = defineProps<{
    columns: readonly ComparisonResultColumn[]
    first: PlaceComparisonSummary['air']
    second?: PlaceComparisonSummary['air']
}>()
const emit = defineEmits<{ retry: [ComparisonSide] }>()
const readings = computed(() => compareStationReadings(props.first, props.second,
    props.columns.some(column => column.retryable.includes('air'))))
</script>

<template>
    <p v-if="first.stationId || second?.stationId" class="pa-comparison__note">
        {{ columns.length === 2 ? 'Наблюдения на ближайших станциях. Оценки PM₂.₅ для выбранных мест нет.'
            : 'Наблюдение на ближайшей станции. Оценки PM₂.₅ для места А нет.' }}
    </p>
    <div v-if="readings.sameReading" class="pa-comparison__shared-air">
        <strong>{{ readings.station || 'Одинаковое показание на двух станциях' }}</strong>
        <span v-if="readings.station" class="pa-comparison__note">Одна станция для обоих</span>
        <p class="pa-comparison__measure">PM₂.₅ <strong>{{ first.text }}</strong> мкг/м³</p>
        <div v-if="readings.station" class="pa-comparison__station-distances">
            <span class="pa-comparison__note">До станции по прямой</span>
            <span v-for="column in columns" :key="column.side" class="pa-comparison__station-distance" :data-side="column.side">
                <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }">{{ column.letter }}</span>
                {{ column.summary?.air.distance != null ? comparisonDistanceLabel(column.summary.air.distance) : 'Неизвестно' }}
            </span>
        </div>
        <p class="pa-comparison__note">{{ readings.hour }} · время источника</p>
    </div>
    <p v-else-if="first.value !== null || second?.value != null" class="pa-comparison__note">PM₂.₅ на станции · мкг/м³</p>
    <p v-if="readings.station && !readings.sameReading" class="pa-comparison__equal">Одна станция для обоих · {{ readings.station }}</p>
    <p v-if="readings.bothMissing" class="pa-comparison__note">{{ first.text }} для обоих мест</p>
    <template v-else-if="!readings.sameReading || !readings.station">
        <div v-for="column in columns" :key="column.side" :data-side="column.side">
            <div class="pa-comparison__detail-row">
                <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }">{{ column.letter }}</span>
                <template v-if="column.summary">
                    <strong v-if="!readings.sameReading" :class="{ 'pa-comparison__measure': column.summary.air.value !== null }">{{ column.summary.air.text }}</strong>
                    <span v-if="!readings.station && column.summary.air.station">{{ column.summary.air.station }}</span>
                    <span v-if="column.summary.air.distance !== null" class="pa-comparison__distance">До станции {{ comparisonDistanceLabel(column.summary.air.distance) }}</span>
                    <button v-if="column.retryable.includes('air')" class="pa-comparison__link" type="button" @click="emit('retry', column.side)">Повторить загрузку воздуха</button>
                </template>
                <span v-else>Место не выбрано</span>
            </div>
        </div>
    </template>
    <p v-if="!readings.sameReading && readings.hour" class="pa-comparison__note">{{ readings.hour }} · время источника</p>
    <p v-else-if="!readings.sameReading && readings.day" class="pa-comparison__note">
        {{ readings.day }} · <span v-for="column in columns" :key="column.side">{{ column.letter }} {{ column.summary?.air.hour?.slice(12) }} </span>· время источника
    </p>
    <p v-else-if="!readings.sameReading && (first.hour || second?.hour)" class="pa-comparison__note">
        <template v-for="column in columns" :key="column.side"><span v-if="column.summary?.air.hour">{{ column.letter }} · {{ column.summary.air.hour }} </span></template>
        · время источника
    </p>
</template>
