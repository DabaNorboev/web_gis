<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { RadioTower, ChevronRight } from '@lucide/vue'
import type { AnalysisStation, AirObservation } from '@/types/placeAnalysis'
import { airReadingLabel, airStationDistanceLabel } from '@/utils/airObservation'

const props = defineProps<{
    stations: readonly AnalysisStation[]
    nearestStation?: AnalysisStation
    selectedStation: string | null
    highlightedStation: string | null
    airHourRows: ReadonlyMap<string, AirObservation> | null
}>()
const allStationsOpen = defineModel<boolean>('expanded', { required: true })
const emit = defineEmits<{ pin: [string]; station: [string]; highlight: [id: string | null, origin: 'pointer' | 'focus'] }>()
const query = ref('')
const picker = useTemplateRef<HTMLButtonElement>('picker')
const choosing = computed(() => !props.selectedStation || allStationsOpen.value)
const listedStations = computed(() => choosing.value
    ? props.stations.filter(item => item.name.toLowerCase().includes(query.value.trim().toLowerCase()))
    : props.stations.filter(item => item.id === props.selectedStation))
watch(() => props.selectedStation, () => {
    query.value = ''
    allStationsOpen.value = false
})
function closePicker() {
    query.value = ''
    allStationsOpen.value = false
    picker.value?.focus({ preventScroll: true })
}
function escapePicker(event: KeyboardEvent) {
    if (!props.selectedStation) return
    event.stopPropagation()
    closePicker()
}
function choose(id: string) {
    closePicker()
    emit('station', id)
}
function stationHour(id: string) {
    const row = props.airHourRows?.get(id)
    return row ? row.value === null ? 'Нет данных' : `${airReadingLabel(row)} мкг/м³` : null
}
</script>

<template>
    <button v-if="selectedStation && !choosing" type="button" class="pa-outline" @click="emit('pin', selectedStation)">
        {{ listedStations[0]?.selected ? 'Убрать из выбранных' : 'Добавить в выбранные' }}
    </button>
    <button v-if="selectedStation" ref="picker" type="button" class="pa-outline pa-station-picker-toggle" :aria-expanded="choosing"
        aria-controls="pa-air-station-list" @click="choosing ? closePicker() : (allStationsOpen = true)">
        {{ choosing ? 'Закрыть выбор' : 'Сменить станцию' }}
    </button>
    <div class="pa-station-picker" @keydown.esc="escapePicker">
        <input v-if="choosing" v-model="query" type="search" class="pa-outline" aria-label="Поиск станции" placeholder="Найти станцию">
        <p v-if="!listedStations.length" role="status">Станций с таким названием нет.</p>
        <ul id="pa-air-station-list" class="pa-stations" aria-label="Станции мониторинга воздуха">
            <li v-for="item in listedStations" :key="item.id">
                <button type="button" class="pa-station" :class="{ 'is-selected': selectedStation === item.id, 'is-highlighted': highlightedStation === item.id }"
                    @pointerenter="emit('highlight', item.id, 'pointer')" @pointerleave="emit('highlight', null, 'pointer')"
                    @focus="emit('highlight', item.id, 'focus')" @blur="emit('highlight', null, 'focus')"
                    :aria-pressed="selectedStation === item.id" :aria-label="item.name"
                    :aria-describedby="`pa-station-distance-${item.id}${airHourRows?.has(item.id) ? ` pa-station-hour-${item.id}` : ''}`" @click="choose(item.id)">
                    <RadioTower :size="16" aria-hidden="true" />
                    <span class="pa-station__body">
                        <strong>{{ item.name }}</strong>
                        <small :id="`pa-station-distance-${item.id}`"><span v-if="item.selected">Выбранная · </span><span v-else-if="item.group === 'nearest' || item.id === nearestStation?.id">Ближайшая · </span><span v-else-if="item.group === 'other'">Остальные · </span>{{ airStationDistanceLabel(item.distance_m) }}</small>
                        <span v-if="choosing || item.history.status !== 'AVAILABLE'" class="pa-note">{{ item.history.status === 'AVAILABLE' ? 'Есть история выпуска' : 'Нет истории в выпуске' }}</span>
                    </span>
                    <span v-if="airHourRows?.has(item.id)" :id="`pa-station-hour-${item.id}`" class="pa-station__hour" :class="{ 'is-missing': airHourRows.get(item.id)?.value === null }">{{ stationHour(item.id) }}</span>
                    <ChevronRight class="pa-station__chevron" :size="15" aria-hidden="true" />
                </button>
            </li>
        </ul>
    </div>
</template>
