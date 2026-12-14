<script setup lang="ts">
import { computed } from 'vue'
import { RadioTower, ChevronRight } from '@lucide/vue'
import type { AnalysisStation, AirObservation } from '@/types/placeAnalysis'
import { airHourLabel, airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'

const props = defineProps<{
    stations: readonly AnalysisStation[]
    nearestStation?: AnalysisStation
    selectedStation: string | null
    airHourRows: ReadonlyMap<string, AirObservation> | null
    airHour: string | null
    offscreenAirHour: string | null
    defaultAirHour: string | null
}>()
const allStationsOpen = defineModel<boolean>('expanded', { required: true })
const emit = defineEmits<{ station: [string]; 'clear-air-hour': [] }>()
const listedStations = computed(() => allStationsOpen.value ? props.stations
    : props.stations.filter((station, index) => index < 3 || station.id === props.selectedStation))
const hiddenStations = computed(() => props.stations.length - listedStations.value.length)
function stationHour(id: string) {
    const row = props.airHourRows?.get(id)
    return row ? row.value === null ? 'Нет данных' : `${airReadingLabel(row)} мкг/м³` : null
}
</script>

<template>
    <section class="pa-air-hour-panel" :aria-label="offscreenAirHour ? 'Выбранный час PM2,5' : 'Показания станций'">
        <p><strong>PM₂,₅</strong><template v-if="airHour"> · <time :datetime="airHour.replace(' ', 'T')">{{ airHourLabel(airHour) }}</time> · время источника</template>
            <template v-else> · нет общего часа с измерениями</template></p>
        <button v-if="offscreenAirHour" class="pa-outline" type="button" @click="emit('clear-air-hour')">
            {{ defaultAirHour ? 'Вернуться к последнему часу' : 'Снять выбор часа' }}
        </button>
    </section>
    <p v-if="!selectedStation" class="pa-air-list-hint">Выберите станцию, чтобы открыть историю.</p>
    <ul id="pa-air-station-list" class="pa-stations" aria-label="Станции мониторинга воздуха">
        <li v-for="item in listedStations" :key="item.id">
            <button type="button" class="pa-station" :class="{ 'is-selected': selectedStation === item.id }"
                :aria-pressed="selectedStation === item.id" :aria-label="item.name"
                :aria-describedby="`pa-station-distance-${item.id}${airHourRows?.has(item.id) ? ` pa-station-hour-${item.id}` : ''}`" @click="emit('station', item.id)">
                <RadioTower :size="16" aria-hidden="true" />
                <span class="pa-station__body">
                    <strong>{{ item.name }}</strong>
                    <small :id="`pa-station-distance-${item.id}`"><span v-if="item.id === nearestStation?.id">Ближайшая · </span>{{ airStationDistanceLabel(item.distance_m) }}</small>
                </span>
                <span v-if="airHourRows?.has(item.id)" :id="`pa-station-hour-${item.id}`" class="pa-station__hour" :class="{ 'is-missing': airHourRows.get(item.id)?.value === null }">{{ stationHour(item.id) }}</span>
                <ChevronRight class="pa-station__chevron" :size="15" aria-hidden="true" />
            </button>
        </li>
    </ul>
    <button v-if="hiddenStations > 0 || allStationsOpen && stations.length > 3" class="pa-outline" type="button"
        :aria-expanded="allStationsOpen" aria-controls="pa-air-station-list"
        @click="allStationsOpen = !allStationsOpen">{{ allStationsOpen ? 'Свернуть список' : `Показать ещё ${hiddenStations}` }}</button>
</template>
