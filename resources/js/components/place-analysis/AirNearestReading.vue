<script setup lang="ts">
import { computed } from 'vue'
import type { AnalysisStation } from '@/types/placeAnalysis'
import { airHourLabel, airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'

const props = defineProps<{ station: AnalysisStation }>()
const reading = computed(() => props.station.latest)
</script>

<template>
    <div class="pa-air-nearest pa-overview-reading">
        <div class="pa-overview-reading__line">
            <span v-if="reading && reading.value !== null" class="pa-air-nearest__reading">
                PM2,5 <strong>{{ airReadingLabel(reading) }}</strong> мкг/м³
            </span>
            <span v-else>Нет данных PM2,5<template v-if="reading"> · {{ airReadingLabel(reading) }}</template></span>
            <time v-if="reading" title="Время источника, часовой пояс не подтверждён"
                :datetime="reading.observed_at_raw.replace(' ', 'T')">{{ airHourLabel(reading.observed_at_raw) }}</time>
        </div>
        <p>Ближайшая станция · {{ station.name }} · {{ airStationDistanceLabel(station.distance_m) }}</p>
    </div>
</template>
