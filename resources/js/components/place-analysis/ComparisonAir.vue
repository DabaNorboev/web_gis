<script setup lang="ts">
import { computed } from 'vue'
import type { ComparisonSide } from '@/composables/usePlaceComparison'
import type { ComparisonResultColumn } from './comparisonColumn'
import { compareStationReadings } from '@/utils/placeComparisonMetrics'
import { airStationDistance, airStationDistanceLabel } from '@/utils/airObservation'
import type { PlaceComparisonSummary } from '@/utils/placeComparisonSummary'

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
        {{ columns.length === 2 ? 'Оценки PM2,5 для выбранных мест нет.' : 'Оценки PM2,5 для места А нет.' }}
    </p>
    <div v-if="readings.sameReading" class="pa-comparison__shared-air">
        <strong>{{ readings.station ? 'Одна станция для обоих · ' + readings.station : 'Одинаковое показание на двух станциях' }}</strong>
        <p class="pa-comparison__measure">PM2,5 <strong>{{ first.text }}</strong> мкг/м³</p>
        <div v-if="readings.station" class="pa-comparison__station-distances">
            <span class="pa-comparison__note">До станции по прямой</span>
            <span v-for="column in columns" :key="column.side" class="pa-comparison__station-distance" :data-side="column.side">
                <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }">{{ column.letter }}</span>
                {{ column.summary?.air.distance != null ? airStationDistance(column.summary.air.distance) : 'Неизвестно' }}
            </span>
        </div>
        <p class="pa-comparison__note">{{ readings.hour }} · время источника</p>
    </div>
    <div v-else-if="first.stationId || second?.stationId" class="pa-comparison__air-heading">
        <strong>PM2,5 {{ readings.station || !second ? 'на ближайшей станции' : 'на ближайших станциях' }}<template v-if="first.value !== null || second?.value != null"> · мкг/м³</template></strong>
        <span v-if="readings.hour" class="pa-comparison__note">{{ readings.hour }} · время источника</span>
    </div>
    <p v-if="readings.station && !readings.sameReading" class="pa-comparison__equal">Одна станция для обоих · {{ readings.station }}</p>
    <p v-if="readings.bothMissing" class="pa-comparison__note">{{ first.text }} для обоих мест</p>
    <template v-else-if="!readings.sameReading || !readings.station">
        <div v-for="column in columns" :key="column.side" :data-side="column.side">
            <div class="pa-comparison__detail-row">
                <span class="pa-comparison-badge" :class="{ 'is-b': column.index === 1 }">{{ column.letter }}</span>
                <template v-if="column.summary">
                    <strong v-if="!readings.sameReading" :class="{ 'pa-comparison__measure': column.summary.air.value !== null }">{{ column.summary.air.text }}</strong>
                    <span v-if="!readings.station && column.summary.air.station">{{ column.summary.air.station }}</span>
                    <span v-if="column.summary.air.distance !== null" class="pa-comparison__distance">{{ airStationDistanceLabel(column.summary.air.distance) }}</span>
                    <button v-if="column.retryable.includes('air')" class="pa-comparison__link" type="button" @click="emit('retry', column.side)">Повторить загрузку воздуха</button>
                </template>
                <span v-else>Место не выбрано</span>
            </div>
        </div>
    </template>
    <p v-if="!readings.hour && readings.day" class="pa-comparison__note">
        {{ readings.day }} · <span v-for="column in columns" :key="column.side">{{ column.letter }} {{ column.summary?.air.hour?.slice(12) }} </span>· время источника
    </p>
    <p v-else-if="!readings.hour && (first.hour || second?.hour)" class="pa-comparison__note">
        <template v-for="column in columns" :key="column.side"><span v-if="column.summary?.air.hour">{{ column.letter }} · {{ column.summary.air.hour }} </span></template>
        · время источника
    </p>
</template>
