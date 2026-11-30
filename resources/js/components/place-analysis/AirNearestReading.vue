<script setup lang="ts">
import { computed } from 'vue'
import type { AnalysisStation } from '@/types/placeAnalysis'
import { airHourLabel, airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'

const props = defineProps<{ station: AnalysisStation }>()
const reading = computed(() => props.station.latest)
</script>

<template>
    <div class="pa-air-nearest">
        <p><strong>Ближайшая станция</strong> · {{ station.name }} · {{ airStationDistanceLabel(station.distance_m) }}</p>
        <p v-if="reading && reading.value !== null" class="pa-air-nearest__reading">
            <span>PM2,5</span> <strong>{{ airReadingLabel(reading) }}</strong> <span>мкг/м³</span>
        </p>
        <p v-else>Нет данных PM2,5</p>
        <p v-if="reading">
            <time title="Время источника, часовой пояс не подтверждён" :datetime="reading.observed_at_raw.replace(' ', 'T')">{{ airHourLabel(reading.observed_at_raw) }}</time>
            <span v-if="reading.value !== null"> · Измерено на станции</span>
        </p>
    </div>
</template>
