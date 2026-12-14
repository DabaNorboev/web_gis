import { computed, ref, shallowRef, watch } from 'vue'
import { normalizeAnalysisRadius } from '@/place-analysis'
import { usePlaceAnalysis } from '@/composables/usePlaceAnalysis'
import type { AnalysisBlockKey, AnalysisPlace, AnalysisPoint, SatelliteData } from '@/types/placeAnalysis'

export type ComparisonSide = 'a' | 'b'
interface SecondPlace { input: AnalysisPlace; point: AnalysisPoint; label: string; landmark?: string | null }

export function usePlaceComparison() {
    const open = ref(false)
    const active = ref<ComparisonSide>('a')
    const second = shallowRef<SecondPlace | null>(null)
    const stationId = ref<string | null>(null)
    const state = usePlaceAnalysis()

    const satellite = computed(() => {
        const block = state.blocks.satellite.response?.blocks.satellite
        return block?.status === 'READY' ? block.data : null
    })
    const satelliteCatalog = shallowRef<SatelliteData | null>(null)
    const addressChanged = computed(() => Object.values(state.blocks).some(block => block.error?.code === 'ADDRESS_POINT_CHANGED'))
    watch(satellite, data => {
        if (data && state.blocks.satellite.response?.radius_m === state.input.value?.radius_m) satelliteCatalog.value = data
    }, { flush: 'sync' })
    watch(addressChanged, changed => {
        if (!changed) return
        satelliteCatalog.value = null
        stationId.value = null
    }, { flush: 'sync' })
    const air = computed(() => {
        const block = state.blocks.air.response?.blocks.air
        return block?.status === 'READY' ? block.data : null
    })
    const station = computed(() => {
        const stations = air.value?.stations.filter(item => item.crs === 'EPSG:4326') ?? []
        return stations.find(item => item.id === stationId.value)
            ?? stations.reduce<(typeof stations)[number] | null>((nearest, item) =>
                item.distance_m !== null && (nearest === null || item.distance_m < (nearest.distance_m ?? Infinity)) ? item : nearest, null)
    })

    function choose(place: SecondPlace, defaults: { radius: number; date: string | null }) {
        second.value = place
        satelliteCatalog.value = null
        stationId.value = null
        state.setInput({ place: place.input, radius_m: defaults.radius, ...(defaults.date ? { date: defaults.date } : {}) })
        active.value = 'b'
        return state.loadAll()
    }
    function editRadius(value: number) {
        const input = state.input.value
        const radius_m = normalizeAnalysisRadius(value)
        if (!input || radius_m === null || radius_m === input.radius_m) return
        satelliteCatalog.value = null
        state.setInput({ place: input.place, radius_m, ...(input.date ? { date: input.date } : {}) })
        void state.loadRadiusBlocks()
    }
    function editDate(date: string, { requireAvailable = true } = {}) {
        const input = state.input.value
        if (!input || (date || null) === input.date || (requireAvailable && date && !satelliteCatalog.value?.available_dates.some(item => item.date === date))) return
        state.setInput({ place: input.place, radius_m: input.radius_m, ...(date ? { date } : {}) })
        void state.load('satellite')
    }
    function reset() {
        state.setInput(null)
        second.value = null
        satelliteCatalog.value = null
        stationId.value = null
        active.value = 'a'
        open.value = false
    }
    function retry(key: AnalysisBlockKey) {
        void state.load(key)
    }
    return { open, active, second, state, air, satellite, satelliteCatalog, station, stationId, choose, editRadius, editDate, reset, retry }
}
