<script setup lang="ts">
import { computed, ref, useTemplateRef, watch } from 'vue'
import { ArrowDown, ArrowUp, Search, ChevronRight } from '@lucide/vue'
import type { AirSnapshotState } from '@/composables/useAirSnapshotRequest'
import type { AnalysisStation, AirObservation } from '@/types/placeAnalysis'
import { observationHour } from '@/utils/observationDate'
import AirScale from './AirScale.vue'
import { stationColor } from '@/utils/airScale'
import { airReadingLabel, airStationDistance } from '@/utils/airObservation'

const props = defineProps<{
    stations: readonly AnalysisStation[]
    nearestStation?: AnalysisStation
    selectedStation: string | null
    highlightedStation: string | null
    airHourRows: ReadonlyMap<string, AirObservation> | null
    airHour: string | null
    chartOnly: boolean
    explicitHour: string | null
    defaultAirHour: string | null | undefined
    hourPhase: AirSnapshotState<unknown>['phase']
}>()
const allStationsOpen = defineModel<boolean>('expanded', { required: true })
const emit = defineEmits<{ station: [string]; highlight: [id: string | null, origin: 'pointer' | 'focus']; 'clear-air-hour': []; 'retry-hour': [] }>()
const hourSummary = useTemplateRef<HTMLElement>('hourSummary')

function changeHour(action: 'clear-air-hour' | 'retry-hour') {
    hourSummary.value?.focus({ preventScroll: true })
    if (action === 'clear-air-hour') emit('clear-air-hour')
    else emit('retry-hour')
}
const query = ref('')
const picker = useTemplateRef<HTMLButtonElement>('picker')
const choosing = computed(() => !props.selectedStation || allStationsOpen.value)
type SortKey = 'distance' | 'reading'
const sortKey = ref<SortKey>('distance')
const ascending = ref(true)
function sortBy(key: SortKey) {
    ascending.value = key === sortKey.value ? !ascending.value : key === 'distance'
    sortKey.value = key
}
function sortValue(station: AnalysisStation) {
    return sortKey.value === 'distance' ? station.distance_m : props.airHourRows?.get(station.id)?.value
}
const listedStations = computed(() => {
    if (!choosing.value) return props.stations.filter(item => item.id === props.selectedStation)
    const term = query.value.trim().toLowerCase()
    const matches = props.stations.filter(item => item.name.toLowerCase().includes(term))
    if (sortKey.value === 'distance' && ascending.value) return matches
    return matches.sort((a, b) => {
        const left = sortValue(a)
        const right = sortValue(b)
        if (left == null || right == null) return Number(left == null) - Number(right == null)
        return ascending.value ? left - right : right - left
    })
})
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
const stationRows = computed(() => listedStations.value.map(item => ({ item, reading: props.airHourRows?.get(item.id) })))
const columns = { distance: 'По прямой', reading: 'PM2,5' }
</script>

<template>
    <section ref="hourSummary" tabindex="-1" class="pa-air-hour-panel"
        :aria-label="explicitHour ? 'Выбранный час PM2,5' : 'Показания станций'">
        <p><strong :class="{ 'pa-visually-hidden': airHour && !chartOnly && (!explicitHour || explicitHour === defaultAirHour) }">{{ chartOnly ? 'Этот час доступен только на графике'
            : explicitHour && explicitHour !== defaultAirHour ? 'Архив PM2,5 на карте' : 'PM2,5 на карте' }}</strong><template v-if="airHour">
            <time :datetime="airHour.replace(' ', 'T')">{{ observationHour(airHour) }}</time>
        </template></p>
        <div v-if="!chartOnly" role="status">
            <span v-if="!airHour">{{ defaultAirHour === null ? 'В выпуске нет числовых наблюдений.' : 'Общий час не указан.' }}</span>
            <span v-else-if="hourPhase === 'loading'">Загрузка значений за час…</span>
            <span v-else-if="hourPhase === 'snapshot-changed'">Выпуск изменился. Нажмите «Обновить» у списка станций.</span>
            <span v-else-if="hourPhase === 'error'">Не удалось загрузить значения за час.</span>
        </div>
        <div v-if="chartOnly || explicitHour || hourPhase === 'error'" class="pa-air-hour-panel__actions">
            <button v-if="explicitHour || chartOnly" class="pa-outline" type="button" @click="changeHour('clear-air-hour')">
                {{ defaultAirHour ? 'Вернуться к последнему часу' : 'Снять выбор часа' }}
            </button>
            <button v-if="!chartOnly && airHour && hourPhase === 'error'" class="pa-outline" type="button"
                @click="changeHour('retry-hour')">Повторить</button>
        </div>
    </section>
    <button v-if="selectedStation" ref="picker" type="button" class="pa-outline pa-station-picker-toggle" :aria-expanded="choosing"
        aria-controls="pa-air-station-list" @click="choosing ? closePicker() : (allStationsOpen = true)">
        {{ choosing ? 'Закрыть выбор' : 'Сменить станцию' }}
    </button>
    <div class="pa-station-picker" @keydown.esc="escapePicker">
        <template v-if="choosing">
            <div class="pa-station-scale">
                <div><strong>PM2,5 · мкг/м³</strong><span><i class="pa-station-dot"></i>Нет данных</span></div>
                <AirScale />
            </div>
            <label class="pa-station-search">
                <Search :size="16" aria-hidden="true" />
                <input v-model="query" type="search" class="pa-outline" aria-label="Поиск станции" placeholder="Найти станцию">
            </label>
            <div class="pa-station-columns">
                <span>Станция</span>
                <button v-for="(label, key) in columns" :key="key" type="button" @click="sortBy(key)"
                    :aria-label="label + (sortKey === key ? ascending ? ', по возрастанию' : ', по убыванию' : '')">
                    {{ label }}
                    <component v-if="sortKey === key" :is="ascending ? ArrowUp : ArrowDown" :size="14" aria-hidden="true" />
                </button>
            </div>
        </template>
        <p v-if="!listedStations.length" role="status">Станций с таким названием нет.</p>
        <ul :class="{ 'is-compact': !choosing }" id="pa-air-station-list" class="pa-stations" aria-label="Станции мониторинга воздуха">
            <li v-for="{ item, reading } in stationRows" :key="item.id">
                <button type="button" class="pa-station" :class="{ 'is-nearest': item.id === nearestStation?.id, 'is-selected': selectedStation === item.id, 'is-highlighted': highlightedStation === item.id }"
                    @pointerenter="emit('highlight', item.id, 'pointer')" @pointerleave="emit('highlight', null, 'pointer')"
                    @focus="emit('highlight', item.id, 'focus')" @blur="emit('highlight', null, 'focus')"
                    :aria-pressed="selectedStation === item.id" :aria-label="item.name"
                    :aria-describedby="`${item.id === nearestStation?.id ? `pa-nearest-${item.id} ` : ''}pa-station-distance-${item.id}${reading ? ` pa-station-hour-${item.id}` : ''}`" @click="choose(item.id)">
                    <span class="pa-station__body">
                        <i class="pa-station-dot" aria-hidden="true" :style="{ background: stationColor(reading?.value) }"></i>
                        <strong>{{ item.name }}</strong>
                        <span v-if="item.id === nearestStation?.id" :id="`pa-nearest-${item.id}`" class="pa-note">Ближайшая</span>
                        <span v-if="item.history.status !== 'AVAILABLE'" class="pa-note">Нет истории в выпуске</span>
                    </span>
                    <small :id="`pa-station-distance-${item.id}`">
                        <template v-if="item.distance_m !== null">{{ airStationDistance(item.distance_m) }}<span class="pa-visually-hidden"> по прямой</span></template>
                        <template v-else>—<span class="pa-visually-hidden">Расстояние неизвестно</span></template>
                    </small>
                    <span v-if="reading" :id="`pa-station-hour-${item.id}`" class="pa-station__hour"
                        :class="{ 'is-missing': reading.value === null }">
                        <template v-if="reading.value != null">{{ airReadingLabel(reading) }}<span :class="{ 'pa-visually-hidden': choosing }"> мкг/м³</span></template>
                        <template v-else>Нет данных</template>
                    </span>
                    <ChevronRight class="pa-station__chevron" :size="15" aria-hidden="true" />
                </button>
            </li>
        </ul>
    </div>
</template>
